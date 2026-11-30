-- Keep the stored setting aligned with the fixed seven-day retention policy.
-- Message and conversation cleanup is performed by the application and worker.
ALTER TABLE chatbot_settings ALTER COLUMN memory_retention_days SET DEFAULT 7;
UPDATE chatbot_settings SET memory_retention_days = 7 WHERE memory_retention_days <> 7;
