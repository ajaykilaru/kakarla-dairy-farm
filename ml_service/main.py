"""Isolated ML service for the Kakarla Dairy Farm dashboard.

It reads anonymised, historical delivery data only. It never writes to MySQL or
changes delivery, payment, customer, or billing records.
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.multioutput import MultiOutputRegressor

app = FastAPI(title="Kakarla Dairy Farm ML Service", version="1.0.0")
ROOT = Path(__file__).resolve().parents[1]
DATASET = Path(os.getenv("ML_DATASET_PATH", ROOT / "research" / "data" / "kakarla_delivery_records_anonymized.csv"))
MIN_TRAINING_DAYS = 14
WINDOW = 7

def load_data() -> pd.DataFrame:
    if not DATASET.exists():
        raise FileNotFoundError(f"Dataset not found at {DATASET}")
    frame = pd.read_csv(DATASET)
    required = {"customer_id", "milk_type", "quantity_litres", "delivered_at", "status"}
    missing = required - set(frame.columns)
    if missing:
        raise ValueError(f"Dataset is missing columns: {', '.join(sorted(missing))}")
    frame["delivered_at"] = pd.to_datetime(frame["delivered_at"], errors="coerce")
    frame["quantity_litres"] = pd.to_numeric(frame["quantity_litres"], errors="coerce")
    frame = frame[(frame["status"].astype(str).str.lower().isin(["completed", "saved"])) & frame["delivered_at"].notna() & frame["quantity_litres"].notna()].copy()
    frame["date"] = frame["delivered_at"].dt.date.astype(str)
    return frame

def trend(frame: pd.DataFrame) -> list[dict[str, Any]]:
    output = frame.groupby(["date", "milk_type"], as_index=False)["quantity_litres"].sum().pivot(index="date", columns="milk_type", values="quantity_litres").fillna(0).reset_index()
    return [{"date": str(row["date"]), "cow_litres": float(row.get("cow", 0)), "buffalo_litres": float(row.get("buffalo", 0))} for _, row in output.iterrows()]

def build_training(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, list[str], pd.DataFrame]:
    # A missing day remains unknown: only fully observed cow+buffalo customer-days
    # are used. This prevents missing records from silently becoming zero deliveries.
    daily = frame.groupby(["customer_id", "date", "milk_type"], as_index=False)["quantity_litres"].sum().pivot(index=["customer_id", "date"], columns="milk_type", values="quantity_litres").reset_index()
    if not {"cow", "buffalo"}.issubset(daily.columns):
        return np.empty((0, WINDOW * 2 + 1)), np.empty((0, 2)), [], daily
    daily["date"] = pd.to_datetime(daily["date"])
    daily = daily.dropna(subset=["cow", "buffalo"]).sort_values(["customer_id", "date"])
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

def summary() -> dict[str, Any]:
    frame = load_data()
    history = trend(frame)
    X, y, dates, daily = build_training(frame)
    dataset = {"records": int(len(frame)), "customers": int(frame["customer_id"].nunique()), "days": int(frame["date"].nunique()), "source": DATASET.name}
    model_info: dict[str, Any] = {"algorithm": "Multi-output Random Forest Regressor", "features": "Previous 7 dated delivery days, milk type, and weekday", "status": "needs_data", "reason": "At least 14 consecutive, fully observed customer-days are required before validation."}
    metrics: dict[str, Any] = {"mae": None, "rmse": None, "wape": None, "label": "Insufficient valid history"}
    forecast = {"forecast_date": None, "cow_litres": 0, "buffalo_litres": 0, "farm_total_litres": 0}
    if len(X) >= 20 and len(set(dates)) >= MIN_TRAINING_DAYS:
        split = max(1, int(len(X) * 0.2)); train_x, test_x = X[:-split], X[-split:]; train_y, test_y = y[:-split], y[-split:]
        model = MultiOutputRegressor(RandomForestRegressor(n_estimators=200, random_state=42, min_samples_leaf=2))
        model.fit(train_x, train_y)
        predicted = model.predict(test_x)
        metrics = {"mae": float(mean_absolute_error(test_y, predicted)), "rmse": float(mean_squared_error(test_y, predicted) ** 0.5), "wape": float(np.abs(test_y - predicted).sum() / max(np.abs(test_y).sum(), 1) * 100), "label": "Chronological hold-out validation"}
        model_info.update({"status": "ready", "reason": "Chronological hold-out validation completed."})
        latest = daily.sort_values("date").groupby("customer_id").tail(WINDOW)
        rows = []
        for _, group in latest.groupby("customer_id"):
            group = group.sort_values("date")
            if len(group) != WINDOW or (group["date"].diff().dropna().dt.days != 1).any(): continue
            rows.append(group[["cow", "buffalo"]].to_numpy(dtype=float).reshape(-1).tolist() + [float((group.iloc[-1]["date"] + pd.Timedelta(days=1)).dayofweek)])
        if rows:
            values = model.predict(np.array(rows)).clip(min=0).sum(axis=0)
            next_date = max(daily["date"]) + pd.Timedelta(days=1)
            forecast = {"forecast_date": str(next_date.date()), "cow_litres": float(values[0]), "buffalo_litres": float(values[1]), "farm_total_litres": float(values.sum())}
    return {"dataset": dataset, "daily_trend": history, "model": model_info, "metrics": metrics, "forecast": forecast}

@app.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "dataset": str(DATASET)}

@app.get("/summary")
def get_summary() -> dict[str, Any]:
    try:
        return summary()
    except (FileNotFoundError, ValueError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
