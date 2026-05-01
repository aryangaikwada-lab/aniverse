# ⚡ AniVerse — Full-Stack Entertainment Hub

A cyberpunk anime-themed entertainment dashboard with a **real Node.js backend** — zero npm dependencies.

---

## 🚀 Quick Start

```bash
# 1. Make sure Node.js ≥ 18 is installed
node --version

# 2. Start the server
node server.js

# 3. Open your browser
open http://localhost:3000
```

That's it. No `npm install` needed — pure Node.js built-ins only.

---

## 📁 Project Structure

```
aniverse/
├── server.js          ← Backend API server (zero dependencies)
├── package.json
├── README.md
├── data/
│   └── db.json        ← Auto-created JSON database (users, tokens, favourites, activity)
└── public/
    └── index.html     ← Full frontend (HTML + CSS + JS)
```

---

## 🔌 API Endpoints

| Method   | Endpoint                  | Auth | Description                         |
|----------|---------------------------|------|-------------------------------------|
| `GET`    | `/api/health`             | No   | Server health check                 |
| `GET`    | `/api/platforms`          | No   | List all platforms                  |
| `GET`    | `/api/platforms?category=anime` | No | Filter by category             |
| `POST`   | `/api/auth/register`      | No   | Create account                      |
| `POST`   | `/api/auth/login`         | No   | Login (returns JWT token)           |
| `POST`   | `/api/auth/logout`        | ✅   | Invalidate token server-side        |
| `GET`    | `/api/auth/me`            | ✅   | Get current user profile            |
| `GET`    | `/api/favourites`         | ✅   | Get user's favourite platforms      |
| `POST`   | `/api/favourites`         | ✅   | Add a platform to favourites        |
| `DELETE` | `/api/favourites/:id`     | ✅   | Remove a platform from favourites   |
| `GET`    | `/api/activity`           | ✅   | Get user's recent visits (last 20)  |
| `POST`   | `/api/activity`           | ✅   | Log a platform visit                |
| `GET`    | `/api/stats`              | No   | Global platform visit leaderboard   |

### Auth header
```
Authorization: Bearer <token>
```

---

## 🔐 Security Features

- **PBKDF2** password hashing (100,000 iterations, SHA-512, 64-byte salt)
- **HS256 signed JWTs** — verified on every request
- **Server-side token invalidation** — logout truly invalidates the token
- **Rate limiting** — 10 registrations / 20 logins per IP per minute
- **Path traversal protection** — static file serving is sandboxed
- **Input validation** — all fields validated before DB write
- **Timing-safe password comparison** — prevents timing attacks

---

## 🎮 Demo Login

Use email `demo@aniverse.io` (any password, or click "Demo Login") for instant access without creating an account.

---

## 🌍 Environment Variables

| Variable     | Default                        | Description         |
|--------------|--------------------------------|---------------------|
| `PORT`       | `3000`                         | Server port         |
| `JWT_SECRET` | `aniverse-secret-key-...`      | JWT signing secret  |

```bash
PORT=8080 JWT_SECRET=my-strong-secret node server.js
```

---

## 🧪 Test the API with curl

```bash
# Register
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"AniTester","email":"test@test.com","password":"secret123"}'

# Login
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"secret123"}'

# Get platforms
curl http://localhost:3000/api/platforms?category=anime

# Add favourite (replace TOKEN)
curl -X POST http://localhost:3000/api/favourites \
  -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"platformId":"crunchyroll"}'

# Get stats
curl http://localhost:3000/api/stats
```
