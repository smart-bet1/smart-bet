-- Runs once, when the volume is empty. Integration tests (`pnpm test:integration`) use this
-- database so they never touch development data.
CREATE DATABASE smartbet_test;
