# Локальне середовище: інфраструктура і мікросервіси

Docker Compose піднімає всі допоміжні компоненти платформи. Мікросервіси додаються у Фазах 1–3 ([план](../../docs/3_implementation-plan.md)).

| Сервіс | Призначення | Порт на хості |
| :--- | :--- | :--- |
| `identity-db`, `course-db`, `order-db`, `access-db` | PostgreSQL 16, окрема БД на кожен мікросервіс | 5433–5436 (лише з `docker-compose.dev.yml`) |
| `redis` | Read-модель каталогу | 6380 (dev, змінна `REDIS_HOST_PORT`) |
| `kafka` + `kafka-init` | Apache Kafka 4 (KRaft, 1 брокер), створення топіків | 29092 (dev) |
| `seaweedfs` | Об'єктне сховище, S3 API ([ADR-003](../../docs/adr/0003-object-storage-seaweedfs.md)) | 8333 (dev) |
| `identity-service` | Реєстрація, вхід, refresh token, JWKS (API-REQ-01…03) | — (через `gateway`) |
| `gateway` | Nginx: маршрутизація, rate limiting, ліміти тіла | 8080 |
| `prometheus`, `grafana` | Метрики і дашборди | 9090 (dev), 3001 |
| `kafka-ui` | Перегляд топіків і DLQ (профіль `tools`) | 8081 |

## Запуск

Потрібен Docker Desktop (Windows: бекенд WSL2). У каталозі `src/infra`:

```bash
cp .env.example .env          # змінити паролі
pnpm --filter @f2/identity-service keygen   # один раз: ключ підпису JWT у secrets/ (не комітиться)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
docker compose ps             # усі сервіси healthy, kafka-init — Exited (0)
docker compose logs kafka-init   # перелік створених топіків
```

Інструменти розробника: `docker compose --profile tools up -d kafka-ui`.

Перевірка шлюзу:

```bash
curl -i http://localhost:8080/healthz           # 200 ok
curl -i http://localhost:8080/.well-known/jwks.json     # публічний ключ Identity Service
curl -i -X POST http://localhost:8080/api/v1/auth/register -H "Content-Type: application/json" \
  -d '{"email":"student@example.com","password":"violet-kettle-orbit-42","displayName":"Student"}'   # 201
curl -i http://localhost:8080/api/v1/catalog/courses   # 502 problem+json — сервіс ще не реалізовано
```

Зупинка: `docker compose down` (дані зберігаються у volumes); повне очищення: `docker compose down -v`.

## Примітки

- Версії образів задано в `.env`; після першого запуску варто зафіксувати конкретні теги замість `latest` для `seaweedfs` і `kafka-ui`.
- Bucket `S3_BUCKET` створює Course Service під час старту (операція `CreateBucket`, якщо bucket відсутній).
- Пароль `IDENTITY_DB_PASSWORD` входить у `DATABASE_URL`, тому без символів `@ : / ? #`.
- Порти БД, Kafka, Redis і SeaweedFS публікуються лише з `docker-compose.dev.yml` і лише на `127.0.0.1` ([2.4.5](../../docs/2_design.md#245-захист-периметра-та-конфігурація)).
