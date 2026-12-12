ALTER TABLE send_attempts DROP CONSTRAINT IF EXISTS send_attempts_pkey;
ALTER TABLE send_attempts
  ADD CONSTRAINT send_attempts_account_key_pk PRIMARY KEY (account_id, idempotency_key);
