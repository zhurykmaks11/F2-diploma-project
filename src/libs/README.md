# Спільні бібліотеки (`src/libs`)

Бібліотеки підключаються до сервісів як workspace-залежності (`"@f2/common": "workspace:*"`). Під час розробки й тестів аліаси `@f2/*` вказують на вихідні коди (`tsconfig.json` → `paths`), у production — на зібраний `dist/`.

| Пакет | Призначення | Розділ 2 |
| :--- | :--- | :--- |
| `@f2/contracts` | Топіки Kafka, конверт події `EventEnvelope`, payload доменних подій, порт `EventPublisher`; типи HTTP API, згенеровані з `docs/api/openapi.yaml` (`Api.components['schemas'][...]`) | 2.5 |
| `@f2/common` | `configureHttpApp` (helmet, префікс `/api/v1`, ValidationPipe, problem+json), `DomainError`, `X-Correlation-Id`, `JwtAuthGuard` + `RolesGuard` + `@Public()` / `@Roles()`, `JwksTokenVerifier` (RS256), логер pino з маскуванням, `/metrics`, `loadConfig` (zod) | 2.3.2, 2.4 |
| `@f2/outbox` | Таблиця `outbox`, `appendToOutbox` (у транзакції бізнес-операції), `OutboxRelay` — алгоритм А1 | 2.3.3.1, 2.7 |
| `@f2/kafka` | `IdempotentConsumer` — алгоритм А2 (повтори 1–16 с, DLQ), `KafkaEventPublisher` (ідемпотентний продюсер), `KafkaConsumerRunner` (ручний коміт offset) | 2.3.3.2 |

## Особливості клієнта Kafka

Використовується `@confluentinc/kafka-javascript` у KafkaJS-сумісному режимі ([ADR-002](../../docs/adr/0002-kafka-client-library.md)). Відмінності від `kafkajs`, враховані в адаптерах:

- параметри KafkaJS передаються в блоці `kafkaJS: { ... }` конструкторів `Kafka`, `producer`, `consumer`;
- `fromBeginning` і `autoCommit` задаються в конфігурації консюмера, а не в `subscribe`/`run`;
- offset комітиться вручну (`commitOffsets`, наступний offset = поточний + 1) лише після успішної обробки або запису в DLQ; якщо DLQ недоступна, обробник кидає помилку й повідомлення буде доставлено повторно.

## Тестування

Логіка алгоритмів А1 і А2 залежить лише від портів (`OutboxStore`, `EventPublisher`, `ProcessedEventStore`, `DeadLetterPublisher`) і перевіряється unit-тестами з in-memory реалізаціями. Адаптери TypeORM і Kafka перевіряються інтеграційними тестами з Testcontainers у фазі 1.
