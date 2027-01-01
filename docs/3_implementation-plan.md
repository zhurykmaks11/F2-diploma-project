# План програмної реалізації

> Документ фіксує обсяг, пріоритети, технологічний стек і порядок робіт етапів 4–7 [календарного плану](./README.md#календарний-план-виконання-кваліфікаційної-роботи). Вхідні артефакти: [SRS](./srs.md), [Розділ 2](./2_design.md), [openapi.yaml](./api/openapi.yaml), [ADR](./adr/).

## 1. Обсяг і пріоритети (MoSCoW)

Пріоритети узгоджено з науковим керівником (13.12.2026). Головний критерій — якісно реалізований повний сценарій замість великої кількості незавершених компонентів, тому робота ведеться вертикальними зрізами: спочатку один наскрізний сценарій від каталогу до доступу, далі розширення.

| Пріоритет | Функціональність | Сервіси | Вимоги SRS |
| :--- | :--- | :--- | :--- |
| Must | Маркетплейс: каталог, фільтри, картка курсу | Catalog Query Service, Course Service (без UI автора), Web SPA | [SRS-FUN-10…12](./srs.md#srs-fun-10) |
| Must | Купівля та автоматична видача доступу | Order Service, LiqPay, Access Service | [SRS-FUN-13…24](./srs.md#srs-fun-13), [SRS-FUN-27](./srs.md#srs-fun-27) |
| Must | Автентифікація та ролі | Identity Service | [SRS-FUN-01…04](./srs.md#srs-fun-01) |
| Must | Ядро теми: CQRS, Kafka, Outbox, ідемпотентність, Docker | Усі | [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01), [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02) |
| Should | Створення та публікація курсів авторами (UI) | Course Service, Web SPA | [SRS-FUN-07…09](./srs.md#srs-fun-07) |
| Should | Адмін-панель: стан сервісів, Outbox, DLQ, ролі | Усі, Web SPA | [SRS-FUN-06](./srs.md#srs-fun-06), [SRS-FUN-25](./srs.md#srs-fun-25), [SRS-FUN-26](./srs.md#srs-fun-26) |
| Could | Сертифікати про проходження курсу | Новий модуль Access Service | — |
| Won't | Складна платіжна система (повернення, підписки), відеохостинг і стримінг | — | — |

## 2. Технологічний стек

| Шар | Технології | Примітка |
| :--- | :--- | :--- |
| Мова, середовище | TypeScript (strict), Node.js 22 LTS, ECMAScript-модулі | [ADR-005](./adr/0005-esm-and-vitest.md) |
| Бекенд | NestJS, `@nestjs/cqrs`, `@nestjs/schedule`, `@nestjs/terminus` | Health-endpoint для адмін-панелі |
| Дані | PostgreSQL 16 + TypeORM (міграції), Redis 7 + `ioredis` | Database-per-service |
| Брокер подій | Apache Kafka 4 (KRaft), `@confluentinc/kafka-javascript` | [ADR-002](./adr/0002-kafka-client-library.md) |
| Об'єктне сховище | SeaweedFS (S3 API), `@aws-sdk/client-s3` | [ADR-003](./adr/0003-object-storage-seaweedfs.md) |
| Платежі | LiqPay sandbox + PSP-емулятор у форматі LiqPay | [ADR-004](./adr/0004-payment-provider-liqpay.md) |
| Безпека | `argon2`, `jose` (JWT RS256, JWKS), `class-validator`, `helmet` | [2.4](./2_design.md#24-безпека-застосунку-appsec) |
| Спостережуваність | `nestjs-pino`, `@prometheus-io/client`, Prometheus, Grafana | — |
| Фронтенд | React, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS | Типи API — `openapi-typescript` |
| Інфраструктура | Docker, Docker Compose, Nginx (API Gateway) | Локальне розгортання однією командою |
| Тестування | Vitest, Testcontainers, Supertest, k6 | [ADR-005](./adr/0005-esm-and-vitest.md) |
| CI | GitHub Actions: lint, test, build, Trivy, SonarCloud, `docs-linter` | — |

## 3. Структура репозиторію

Монорепозиторій на pnpm workspaces у каталозі `src/`:

```text
src/
  apps/
    identity-service/      catalog-query-service/   order-service/
    course-service/        access-service/          psp-emulator/
    web/                   (React SPA)
  libs/
    common/     конфігурація, логер, problem+json, guards, correlationId
    outbox/     Transactional Outbox + OutboxRelay (алгоритм А1)
    kafka/      Idempotent Consumer з Retry і DLQ (алгоритм А2)
    contracts/  типи з openapi.yaml і контракти доменних подій
  infra/
    docker-compose.yml, nginx/, prometheus/, grafana/
```

Кожен сервіс має однакову структуру шарів `api/`, `application/`, `domain/`, `infrastructure/` ([2.3.2](./2_design.md#232-архітектура-серверного-ядра-inbound--core--outbound)).

## 4. Фази робіт

| Фаза | Період | Зміст | Критерій завершення |
| :--- | :--- | :--- | :--- |
| 0. Фундамент | 14–31.12.2026 | ADR-002…004 і правки документації; Docker Compose інфраструктури; монорепо, `libs/common`, `libs/outbox`, `libs/kafka`; CI для коду | `docker compose up` піднімає інфраструктуру; шаблон сервісу проходить CI |
| 1. Маркетплейс | 01–31.01.2027 | Identity Service (API-REQ-01…03); Course Service без UI з seed-курсами; Catalog Query Service (API-REQ-04, 05) | Курс, створений seed-скриптом, з'являється в каталозі ≤ 5 с |
| 2. Купівля і доступ | 01–28.02.2027 | Order Service (API-REQ-06…08, А3), `LiqPayAdapter`, PSP-емулятор, Access Service (API-REQ-09, 10, А2), подія `AccessGranted` | UC-01 і UC-02 проходять e2e-тест, зокрема з Kafka, вимкненою на 5 хв |
| 3. Клієнт | 01–31.03.2027 | SPA: вітрина, купівля, «Мої курси»; адмін-панель (стан сервісів, Outbox, DLQ); кабінет автора; дашборди Grafana | Сценарії UC-01…UC-12 доступні через інтерфейс |
| 4. Перевірка | 01–30.04.2027 | Unit та інтеграційні тести, k6 (600 RPS, 10 хв), fault injection, SonarQube, Trivy, OWASP ZAP; Розділи 3–4 | Виконано [SRS-NFR-PERF-01…05](./srs.md#srs-nfr-perf-01) |
| 5. Опційно | після стабілізації Must | Сертифікати | Лише якщо до 31.03 усі Must стабільні |

Фази 0–2 відповідають етапу 4 календарного плану (до 28.02), фаза 3 — етапу 5, фаза 4 — етапам 6–7.

## 5. Процес розробки

- Гілка на кожну фічу (`feature/identity-service`, `feature/order-service`…), Pull Request у `main` із зеленим CI.
- Повідомлення комітів — Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`).
- Definition of Done для сервісу: ендпоінти відповідають `openapi.yaml`; unit-тести домену; інтеграційний тест з Testcontainers; Dockerfile (non-root); метрики й health-endpoint.
- Зміни архітектури фіксуються новим ADR і правкою Розділу 2 в тому самому PR.

## 6. Ризики реалізації

| Ризик | Захід |
| :--- | :--- |
| Обсяг роботи перевищує час | MoSCoW: Could і Should виконуються лише після стабільних Must |
| LiqPay не може надіслати callback на локальний комп'ютер | Тунель (cloudflared) для демонстрації; перевірка статусу через API LiqPay (`action: status`) як резервний канал ([ADR-004](./adr/0004-payment-provider-liqpay.md)) |
| Навантажувальний тест не можна проводити через sandbox LiqPay | PSP-емулятор у форматі LiqPay за тим самим портом `IPaymentGateway` |
| Вразливості транзитивних залежностей (tar 7.x у @confluentinc/kafka-javascript) | Trivy у CI блокує HIGH/CRITICAL; install-time залежність без фіксу в гілці 7.x прийнята з обґрунтуванням і строком дії в `.trivyignore`; Dependabot стежить за новими релізами |
| Ресурси одного хоста | 32 ГБ RAM на робочому ПК; бюджет стеку ≈ 7 ГБ ([2.1.3](./2_design.md#213-ризики-стилю-та-компенсаційні-заходи)) |
