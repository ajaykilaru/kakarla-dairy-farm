# Kakarla Dairy Farm ML service

This is an isolated FastAPI service for the owner-only **ML Forecasting** page. It reads `research/data/kakarla_delivery_records_anonymized.csv` and has no MySQL write access.

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r ml_service\requirements.txt
python -m uvicorn main:app --app-dir ml_service --host 0.0.0.0 --port 8001
```

Set `ML_SERVICE_URL=http://127.0.0.1:8001` in the main application's `.env`. The model uses a chronological hold-out split and reports metrics only when the dataset contains sufficient consecutive, fully observed customer delivery history. It deliberately does not convert unknown/missing dates to zero deliveries.
