# AUTHENTICATION

    npm install
    npm start        # http://localhost:3000  (set PORT=... to change the port)

Production: `NODE_ENV=production` (the cookie gets the Secure flag, HTTPS required).
Behind a reverse proxy: `TRUST_PROXY=1`, otherwise the rate limit counts all requests as one IP.

API: `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`.
Data: SQLite in `data/auth.db`. Passwords: scrypt. Session: HttpOnly cookie `sid`.
