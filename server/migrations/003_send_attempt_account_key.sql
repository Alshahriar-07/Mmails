ALTER TABLE send_attempts DROP PRIMARY KEY;
ALTER TABLE send_attempts ADD PRIMARY KEY (account_id, idempotency_key);
