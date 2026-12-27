-- A transaction the server forgets ends by itself.
--
-- The server sends one statement at a time, and each stops after 8 seconds. So a
-- transaction that is still open after 15 is a mistake, and so is a session that
-- sits in one for 10 without asking anything. Both hold rows others may wait for.
alter role api_server set idle_in_transaction_session_timeout = '10s';
alter role api_server set transaction_timeout = '15s';
alter role auth_server set idle_in_transaction_session_timeout = '10s';
alter role auth_server set transaction_timeout = '15s';
