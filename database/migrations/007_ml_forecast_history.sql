-- Daily owner forecasts are retained so later saved deliveries can be compared
-- with the prediction for that date. This migration does not seed or alter
-- historical delivery records.
CREATE TABLE IF NOT EXISTS ml_forecast_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  forecast_date DATE NOT NULL,
  generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  algorithm VARCHAR(120) NOT NULL,
  dataset_records INT UNSIGNED NOT NULL DEFAULT 0,
  dataset_days INT UNSIGNED NOT NULL DEFAULT 0,
  mae DECIMAL(12,5) NULL,
  rmse DECIMAL(12,5) NULL,
  wape DECIMAL(12,5) NULL,
  farm_cow_litres DECIMAL(12,5) NOT NULL DEFAULT 0,
  farm_buffalo_litres DECIMAL(12,5) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_ml_forecast_date (forecast_date)
);

CREATE TABLE IF NOT EXISTS ml_customer_forecasts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  predicted_cow_litres DECIMAL(10,5) NOT NULL DEFAULT 0,
  predicted_buffalo_litres DECIMAL(10,5) NOT NULL DEFAULT 0,
  CONSTRAINT fk_ml_customer_forecast_run FOREIGN KEY (run_id) REFERENCES ml_forecast_runs(id) ON DELETE CASCADE,
  CONSTRAINT fk_ml_customer_forecast_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  UNIQUE KEY uq_ml_forecast_customer (run_id, customer_id)
);
