# Distributed E-Commerce Platform for Digital Goods and Courses

[![docs-linter](https://github.com/zhurykmaks11/F2-diploma-project/actions/workflows/docs-linter.yml/badge.svg)](https://github.com/zhurykmaks11/F2-diploma-project/actions/workflows/docs-linter.yml)

> Кваліфікаційний бакалаврський проєкт зі спеціальності **121 «Інженерія програмного забезпечення» (F2)**.  
> **Тема:** Розподілена платформа електронної комерції цифрових товарів та курсів на основі патерна CQRS та подієво-керованої архітектури.

---

## 🏗 Архітектурний огляд (System Architecture)
Проєкт реалізує хмароорієнтовану мікросервісну архітектуру з повним логічним та фізичним розділенням операцій мутації даних (**Command Side**) та їх вибірки (**Query Side**) за патерном **CQRS**. 
Для забезпечення асинхронної міжсервісної взаємодії та досягнення остаточної узгодженості даних (**Eventual Consistency**) використовується розподілений брокер повідомлень **Apache Kafka**.

* **Write Model (OLTP):** PostgreSQL (гарантія ACID-транзакцій для замовлень та білінгу).
* **Read Model & Cache:** Redis (високопродуктивне кешування гарячих вибірок каталогу та read-моделей).
* **Event Bus:** Apache Kafka (гарантована доставка подій за патерном *Transactional Outbox*).

---

## 📁 Структура репозиторію (Docs-as-Code)
Згідно з інженерними стандартами, документація проєкту зберігається безпосередньо в репозиторії поруч із кодом:
* `/docs` — офіційна пояснювальна записка та технічна документація проєкту:
  * `0_intro.md` — Вступ, актуальність, науковий апарат (об'єкт, предмет, мета, завдання) — планується.
  * [`1_analysis.md.txt`](docs/1_analysis.md.txt) — Аналіз предметної області (As-Is/To-Be), функціональні (Core Features) та нефункціональні вимоги (NFRs), конкурентний аналіз аналогів.
  * [`srs.md`](docs/srs.md) — Специфікація вимог (ISO/IEC/IEEE 29148).
  * [`2_design.md`](docs/2_design.md) — Розділ 2: обґрунтування стилю, C4 Model, AppSec, API, Use Cases, ERD, інтеграційний аудит.
  * [`api/openapi.yaml`](docs/api/openapi.yaml) — контракт REST API (OpenAPI 3.0.3); [`adr/`](docs/adr/) — архітектурні рішення.
  * `3_implementation.md` — Програмна реалізація критичних вузлів, інструментальний аудит та результати тестування.
  * `4_conclusions.md` — Загальні висновки до проєкту.
* `/src` — вихідний код: `infra/` (Docker Compose інфраструктури, Nginx, Prometheus, Grafana); мікросервіси й Web SPA додаються за [планом реалізації](docs/3_implementation-plan.md).
* `/scripts` — службові скрипти перевірки документації (`check_api_map.py`).
* `.github/workflows/docs-linter.yml` — CI-перевірка документації: `markdownlint` та відповідність карти маршрутів `openapi.yaml` на кожен Pull Request у `main`.

**Пояснювальна записка (Google Doc):** [F2_Diploma — консолідований документ](https://docs.google.com/document/d/1UnJKrh4ptrQhKzZzp3ed9faqQ8TMPG-QCXeDOwLvBUA/edit) — Розділи 1–2 у форматі для нормоконтролю.

---

## 🚀 Технологічний стек (Tech Stack)
* **Мови програмування:** TypeScript, SQL
* **Бекенд:** Node.js, NestJS
* **Брокер повідомлень:** Apache Kafka
* **Бази даних та сховища:** PostgreSQL, Redis
* **Фронтенд:** React, TypeScript, Tailwind CSS
* **Інфраструктура та DevOps:** Docker, Docker Compose, Nginx (API Gateway)



## 🛠 Локальне розгортання (Quick Start)

Для підняття інфраструктурного середовища (PostgreSQL, Redis, Kafka, SeaweedFS, Nginx, Prometheus, Grafana) потрібен Docker Desktop. Детальніше — [src/infra/README.md](src/infra/README.md).

```bash
cd src/infra
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
```

### Розробка коду

Потрібні Node.js 22 LTS (`.nvmrc`) і pnpm (`corepack enable`). Монорепозиторій — pnpm workspaces, ECMAScript-модулі, тести на Vitest ([ADR-005](docs/adr/0005-esm-and-vitest.md)).

```bash
pnpm install
pnpm lint        # ESLint, зокрема правило залежностей Clean Architecture
pnpm typecheck
pnpm test        # unit та інтеграційні тести (pnpm test:cov — з покриттям)
pnpm build
pnpm contracts:generate   # типи TypeScript з docs/api/openapi.yaml
```

Спільні бібліотеки описано в [src/libs/README.md](src/libs/README.md).
