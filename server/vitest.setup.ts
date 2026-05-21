// Provide minimum env vars before any module imports `config/env` (which
// validates + exits on missing values). Real values come from the test runner's
// environment in CI; locally we supply sensible dev defaults.
process.env.DATABASE_URL ??= 'postgresql://typestack:typestack@postgres:5432/typestack';
process.env.REDIS_URL ??= 'redis://redis:6379';
process.env.JWT_SECRET ??= 'test-jwt-secret-please-replace-1234567890';
process.env.STORAGE_PATH ??= '/fonts';
process.env.GOOGLE_FONTS_API_KEY ??= '';
process.env.NODE_ENV ??= 'test';
