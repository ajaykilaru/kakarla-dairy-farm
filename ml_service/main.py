"""Isolated ML service for the Kakarla Dairy Farm dashboard.

It reads anonymised, historical delivery data only. It never writes to MySQL or
changes delivery, payment, customer, or billing records.
"""
from __future__ import annotations

import os
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import joblib
from fastapi import FastAPI, Header, HTTPException
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.multioutput import MultiOutputRegressor

app = FastAPI(title="Kakarla Dairy Farm ML Service", version="1.0.0")
ROOT = Path(__file__).resolve().parents[1]
DATASET = Path(os.getenv("ML_DATASET_PATH", ROOT / "research" / "data" / "kakarla_delivery_records_anonymized.csv"))
MODEL_PATH = Path(os.getenv("ML_MODEL_PATH", ROOT / "ml_service" / "artifacts" / "demand_model.joblib"))
MIN_TRAINING_DAYS = 14
WINDOW = 7

def normalize_data(frame: pd.DataFrame) -> pd.DataFrame:
    required = {"customer_id", "milk_type", "quantity_litres", "delivered_at", "status"}
    missing = required - set(frame.columns)
    if missing:
        raise ValueError(f"Dataset is missing columns: {', '.join(sorted(missing))}")
    if "active" not in frame.columns:
        frame["active"] = True
    frame["delivered_at"] = pd.to_datetime(frame["delivered_at"], errors="coerce")
    frame["quantity_litres"] = pd.to_numeric(frame["quantity_litres"], errors="coerce")
    frame = frame[(frame["status"].astype(str).str.lower().isin(["completed", "saved"])) & frame["delivered_at"].notna() & frame["quantity_litres"].notna()].copy()
    frame["date"] = frame["delivered_at"].dt.date.astype(str)
    return frame

def load_data() -> pd.DataFrame:
    if not DATASET.exists():
        raise FileNotFoundError(f"Dataset not found at {DATASET}")
    return normalize_data(pd.read_csv(DATASET))

def trend(frame: pd.DataFrame) -> list[dict[str, Any]]:
    output = frame.groupby(["date", "milk_type"], as_index=False)["quantity_litres"].sum().pivot(index="date", columns="milk_type", values="quantity_litres").fillna(0).reset_index()
    return [{"date": str(row["date"]), "cow_litres": float(row.get("cow", 0)), "buffalo_litres": float(row.get("buffalo", 0))} for _, row in output.iterrows()]

def grouped_trend(frame: pd.DataFrame, frequency: str) -> list[dict[str, Any]]:
    if frame.empty:
        return []
    dates = pd.to_datetime(frame["date"])
    if frequency == "weekly":
        bucket = dates.dt.to_period("W-SUN").dt.start_time.dt.strftime("%Y-%m-%d")
    else:
        bucket = dates.dt.to_period("M").astype(str)
    grouped = frame.assign(bucket=bucket).groupby(["bucket", "milk_type"], as_index=False)["quantity_litres"].sum()
    output = grouped.pivot(index="bucket", columns="milk_type", values="quantity_litres").fillna(0).reset_index()
    return [{"date": str(row["bucket"]), "cow_litres": float(row.get("cow", 0)), "buffalo_litres": float(row.get("buffalo", 0))} for _, row in output.iterrows()]

def build_training(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, list[str], pd.DataFrame]:
    # A missing customer-day remains unknown and is not filled with zero.
    daily = frame.groupby(["customer_id", "date", "milk_type"], as_index=False)["quantity_litres"].sum().pivot(index=["customer_id", "date"], columns="milk_type", values="quantity_litres").reset_index()
    if not {"cow", "buffalo"}.issubset(daily.columns):
        return np.empty((0, WINDOW * 2 + 1)), np.empty((0, 2)), [], daily
    daily["date"] = pd.to_datetime(daily["date"])
    # A customer-day exists only when at least one saved delivery row exists.
    # On such an observed day, no row for the other milk type means zero litres
    # of that type. Entire missing customer-days remain absent and are never
    # filled with zero; the consecutive-date checks below reject those gaps.
    daily[["cow", "buffalo"]] = daily[["cow", "buffalo"]].fillna(0)
    daily = daily.sort_values(["customer_id", "date"])
    features: list[list[float]] = []; targets: list[list[float]] = []; dates: list[str] = []
    for customer_id, group in daily.groupby("customer_id"):
        group = group.sort_values("date").reset_index(drop=True)
        for index in range(WINDOW, len(group)):
            history = group.iloc[index - WINDOW:index]
            # Do not bridge calendar gaps because the missing dates are unknown.
            if (history["date"].diff().dropna().dt.days != 1).any() or (group.loc[index, "date"] - history.iloc[-1]["date"]).days != 1:
                continue
            vector = history[["cow", "buffalo"]].to_numpy(dtype=float).reshape(-1).tolist()
            features.append(vector + [float(group.loc[index, "date"].dayofweek)])
            targets.append([float(group.loc[index, "cow"]), float(group.loc[index, "buffalo"])])
            dates.append(str(group.loc[index, "date"].date()))
    return np.array(features), np.array(targets), dates, daily

def summary(records: list[dict[str, Any]] | None = None, as_of_date: str | None = None, active_customer_ids: list[Any] | None = None, imported_history_count: int = 0) -> dict[str, Any]:
    frame = load_data() if records is None else normalize_data(pd.DataFrame(records, columns=["customer_id", "milk_type", "quantity_litres", "delivered_at", "status", "active"]))
    history = trend(frame)
    weekly_history = grouped_trend(frame, "weekly")
    monthly_history = grouped_trend(frame, "monthly")
    X, y, dates, daily = build_training(frame)
    dataset = {"records": int(len(frame)), "customers": int(frame["customer_id"].nunique()), "days": int(frame["date"].nunique()), "source": DATASET.name if records is None else ("live_database_with_imported_history" if imported_history_count else "live_database"), "imported_history_records": int(imported_history_count)}
    model_info: dict[str, Any] = {"algorithm": "Multi-output Random Forest Regressor", "features": "Previous 7 dated delivery days, milk type, and weekday", "status": "needs_data", "reason": "At least 14 dated target days and 20 sequential customer examples are required for chronological validation."}
    metrics: dict[str, Any] = {"mae": None, "rmse": None, "wape": None, "label": "Insufficient valid history"}
    forecast = {"forecast_date": None, "cow_litres": 0, "buffalo_litres": 0, "farm_total_litres": 0}
    if len(X) >= 20 and len(set(dates)) >= MIN_TRAINING_DAYS:
        order = np.argsort(np.asarray(dates), kind="stable")
        X = X[order]; y = y[order]; dates = [dates[index] for index in order]
        unique_dates = sorted(set(dates))
        split_at = max(1, int(len(unique_dates) * 0.8))
        cutoff = unique_dates[split_at - 1]
        train_mask = np.asarray([date <= cutoff for date in dates])
        test_mask = ~train_mask
        train_x, test_x = X[train_mask], X[test_mask]; train_y, test_y = y[train_mask], y[test_mask]
        model = MultiOutputRegressor(RandomForestRegressor(n_estimators=200, random_state=42, min_samples_leaf=2))
        model.fit(train_x, train_y)
        predicted = model.predict(test_x)
        metrics = {"mae": float(mean_absolute_error(test_y, predicted)), "rmse": float(mean_squared_error(test_y, predicted) ** 0.5), "wape": float(np.abs(test_y - predicted).sum() / max(np.abs(test_y).sum(), 1) * 100), "label": "Chronological hold-out validation"}
        model_info.update({"status": "ready", "reason": "Chronological hold-out validation completed."})
        # Evaluate on later dates first, then train the deployed model with all
        # available history. No held-out target is used as a feature.
        model = MultiOutputRegressor(RandomForestRegressor(n_estimators=200, random_state=42, min_samples_leaf=2))
        model.fit(X, y)
        MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(model, MODEL_PATH)
        model_info["artifact"] = MODEL_PATH.name
        active_ids = set(str(value) for value in active_customer_ids) if active_customer_ids is not None else set(frame.loc[frame["active"].astype(str).str.lower().isin(["true", "1", "yes"]), "customer_id"].astype(str))
        latest_date = pd.Timestamp(daily["date"].max()).date()
        current_date = pd.Timestamp(as_of_date or date.today()).date()
        if not active_ids:
            model_info.update({"status": "needs_recent_data", "reason": "No active customers are available for next-day predictions."})
        elif latest_date != current_date:
            model_info.update({"status": "needs_recent_data", "reason": f"Latest saved deliveries are from {latest_date}; a next-day forecast needs complete current-day records."})
        else:
            latest = daily.sort_values("date").groupby("customer_id").tail(WINDOW)
            rows = []; customer_ids = []
            for _, group in latest.groupby("customer_id"):
                group = group.sort_values("date")
                if str(group.iloc[-1]["customer_id"]) not in active_ids: continue
                if len(group) != WINDOW or (group["date"].diff().dropna().dt.days != 1).any(): continue
                rows.append(group[["cow", "buffalo"]].to_numpy(dtype=float).reshape(-1).tolist() + [float((group.iloc[-1]["date"] + pd.Timedelta(days=1)).dayofweek)])
                customer_ids.append(str(group.iloc[-1]["customer_id"]))
            missing_customers = active_ids - set(customer_ids)
            if missing_customers:
                model_info.update({"status": "needs_recent_data", "reason": f"{len(missing_customers)} active customers lack seven consecutive saved delivery days through {latest_date}; no farm total was generated."})
            elif rows:
                customer_values = model.predict(np.array(rows)).clip(min=0)
                values = customer_values.sum(axis=0)
                next_date = pd.Timestamp(latest_date) + pd.Timedelta(days=1)
                forecast = {"forecast_date": str(next_date.date()), "cow_litres": float(values[0]), "buffalo_litres": float(values[1]), "farm_total_litres": float(values.sum())}
                forecast["customers"] = [
                    {"customer_id": customer_id, "cow_litres": float(prediction[0]), "buffalo_litres": float(prediction[1]), "total_litres": float(prediction.sum())}
                    for customer_id, prediction in zip(customer_ids, customer_values)
                ]
    return {"dataset": dataset, "daily_trend": history, "weekly_trend": weekly_history, "monthly_trend": monthly_history, "model": model_info, "metrics": metrics, "forecast": forecast}

@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "dataset": str(DATASET)}

@app.get("/summary")
def get_summary(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    token = os.getenv("ML_SERVICE_TOKEN", "")
    if os.getenv("NODE_ENV") == "production" and not token:
        raise HTTPException(status_code=503, detail="Configure ML_SERVICE_TOKEN before exposing the ML service")
    if token and authorization != f"Bearer {token}":
        raise HTTPException(status_code=401, detail="Invalid service credentials")
    try:
        return summary()
    except (FileNotFoundError, ValueError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

@app.post("/summary")
def summarize_records(payload: dict[str, Any], authorization: str | None = Header(default=None)) -> dict[str, Any]:
    token = os.getenv("ML_SERVICE_TOKEN", "")
    if token and authorization != f"Bearer {token}":
        raise HTTPException(status_code=401, detail="Invalid service credentials")
    if os.getenv("NODE_ENV") == "production" and not token:
        raise HTTPException(status_code=503, detail="Configure ML_SERVICE_TOKEN before exposing the ML service")
    records = payload.get("records")
    if not isinstance(records, list):
        raise HTTPException(status_code=400, detail="A records array is required")
    try:
        active_ids = payload.get("active_customer_ids")
        if active_ids is not None and not isinstance(active_ids, list):
            raise HTTPException(status_code=400, detail="active_customer_ids must be an array")
        imported_count = payload.get("imported_history_count", 0)
        return summary(records, payload.get("as_of_date"), active_ids, int(imported_count or 0))
    except (ValueError, TypeError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
