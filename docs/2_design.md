# РОЗДІЛ 2. ПРОЄКТУВАННЯ АРХІТЕКТУРИ СИСТЕМИ

> Архітектура описана за ієрархічною моделлю C4 (Simon Brown) за підходом Diagrams-as-Code (Mermaid.js).
> Вхідний контракт вимог — [Специфікація вимог (SRS)](./srs.md). Архітектурні компроміси — каталог [ADR](./adr/).
>
> **Нотація.** Діаграми виконано синтаксисом `flowchart` Mermaid з нотацією C4: тип елемента вказано в квадратних дужках (`[Person]`, `[Container: …]`, `[Component]`), технологія/протокол зв'язку — у підписі стрілки. Колір: темно-синій — актори, синій — контейнери системи, сірий — зовнішні системи та контейнери поза межами діаграми.

## Зміст

- [2.1. Обґрунтування архітектурного стилю та патернів проєктування](#21-обґрунтування-архітектурного-стилю-та-патернів-проєктування)
- [2.2. Контекстне та контейнерне моделювання системи (C4 Model)](#22-контекстне-та-контейнерне-моделювання-системи-c4-model)
- [2.3. Компонентне моделювання та серверне ядро критичного сервісу](#23-компонентне-моделювання-та-серверне-ядро-критичного-сервісу)
- [2.4. Безпека застосунку (AppSec)](#24-безпека-застосунку-appsec)
- [2.5. Специфікація міжсервісних контрактів (API)](#25-специфікація-міжсервісних-контрактів-api)
- [2.6. Моделювання сценаріїв використання (Use Cases)](#26-моделювання-сценаріїв-використання-use-cases)
- [2.7. Проєктування та моделювання баз даних](#27-проєктування-та-моделювання-баз-даних)
- [2.8. Інтеграційний аудит, верифікація та трасування](#28-інтеграційний-аудит-верифікація-та-трасування)
- [Висновки до розділу 2](#висновки-до-розділу-2)

---

## 2.1. Обґрунтування архітектурного стилю та патернів проєктування

### 2.1.1. Архітектурні драйвери

Вибір стилю виконано не за популярністю технологій, а за нефункціональними вимогами [SRS](./srs.md), які найсильніше впливають на структуру системи:

| Драйвер | Вимога SRS | Що вимагає від архітектури |
| :--- | :--- | :--- |
| Асиметричне навантаження | [SRS-NFR-PERF-01](./srs.md#srs-nfr-perf-01): 600 RPS, з них 80 % — читання каталогу | Читання і запис мають масштабуватися окремо; читання не повинно конкурувати з транзакціями оплати за ресурси PostgreSQL. |
| Різні цілі затримки | [SRS-NFR-PERF-02](./srs.md#srs-nfr-perf-02) (p95 ≤ 120 мс) та [SRS-NFR-PERF-03](./srs.md#srs-nfr-perf-03) (p95 ≤ 250 мс) | Для читання потрібна денормалізована модель у пам'яті; для запису — транзакційна нормалізована модель. |
| Гарантія доставки | [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01): 0 втрачених подій при простої брокера | Подія не може публікуватися «поза транзакцією»; потрібен проміжний надійний буфер. |
| Ізоляція відмов | [SRS-NFR-REL-03](./srs.md#srs-nfr-rel-03): відмова каталогу не блокує оплату та видачу доступу | Між Command- і Query-контурами не повинно бути синхронних викликів. |
| Незалежне масштабування | [SRS-NFR-SCAL-01](./srs.md#srs-nfr-scal-01) | Межі розгортання мають збігатися з межами навантаження. |
| Обмежене середовище | [SRS-NFR-ENV-01](./srs.md#srs-nfr-env-01): один хост, 8 vCPU / 16 ГБ RAM, 1 брокер | Кількість компонентів і їхній сумарний обсяг пам'яті обмежені — драйвер, що стримує надмірну декомпозицію. |

### 2.1.2. Порівняння альтернативних стилів

Оцінка за шкалою 1–3 (3 — найкраще задовольняє драйвер).

| Критерій | Модульний моноліт | Мікросервіси із синхронним REST | **Мікросервіси + EDA + CQRS** |
| :--- | :---: | :---: | :---: |
| Окреме масштабування читання і запису (PERF-01) | 1 | 2 | **3** |
| Затримка читання p95 ≤ 120 мс (PERF-02) | 2 | 2 | **3** |
| Ізоляція відмов Query ↔ Command (REL-03) | 1 | 1 | **3** |
| Відсутність втрати подій (REL-01) | 2 | 1 | **3** |
| Простота розгортання та налагодження (ENV-01) | **3** | 2 | 1 |
| Узгодженість даних «одразу після запису» | **3** | 2 | 1 |
| **Сума** | 12 | 10 | **14** |

Модульний моноліт простіший в експлуатації, але одна база і один процес не дозволяють масштабувати каталог окремо від оплати, а збій пулу з'єднань під навантаженням читання зупиняє й прийом вебхуків. Мікросервіси, що взаємодіють лише синхронним REST, утворюють ланцюжки викликів `Order → Catalog → …`: збій одного сервісу каскадно поширюється на інші, а доступність ланцюжка дорівнює добутку доступностей ланок. Тому обрано **гібридний стиль**:

1. **Мікросервісна декомпозиція за bounded contexts** — 5 сервісів (Identity, Course, Catalog Query, Order, Access) із власними БД (database-per-service). Межі сервісів збігаються з межами навантаження: каталог (80 % трафіку) масштабується окремо.
2. **Event-Driven Architecture** — міжсервісна взаємодія лише асинхронна, через доменні події Apache Kafka ([ADR-001](./adr/0001-choice-of-technology.md)). Синхронних REST-викликів між мікросервісами немає; єдиний виняток — завантаження JWKS, результат якого кешується на 10 хв, тому недоступність Identity Service не зупиняє перевірку токенів.
3. **CQRS на рівні контейнерів** — Command-сторона (Course Service, PostgreSQL) відокремлена від Query-сторони (Catalog Query Service, Redis). Read-модель будується з подій `CourseUpserted` і за потреби перебудовується повторним читанням топіка.

Свідомий компроміс стилю — **eventual consistency**: зміна курсу з'являється в каталозі із затримкою до 5 с ([SRS-NFR-PERF-05](./srs.md#srs-nfr-perf-05)), доступ до курсу — до 2 с після оплати ([SRS-NFR-PERF-04](./srs.md#srs-nfr-perf-04)). Для інтерфейсу це компенсується статусом «Оплата обробляється» та опитуванням `GET /orders/{orderId}`. Сильна узгодженість потрібна лише всередині одного агрегата (замовлення) і забезпечується локальною транзакцією PostgreSQL.

### 2.1.3. Ризики стилю та компенсаційні заходи

| Ризик | Наслідок | Захід у проєкті |
| :--- | :--- | :--- |
| Kafka — єдина точка відмови (1 брокер, replication factor = 1 за [SRS-NFR-ENV-01](./srs.md#srs-nfr-env-01)) | Події не публікуються, доступ після оплати не видається | Transactional Outbox: замовлення та оплати приймаються, події накопичуються в таблиці `outbox` і публікуються після відновлення брокера (алгоритм [А1](#2331-алгоритм-а1-outbox-relay)). Сценарій перевіряється fault injection `docker stop kafka` на 5 хв. Для продуктивного середовища — 3 брокери, `replication.factor=3`, `min.insync.replicas=2`. |
| Каскадні збої синхронних викликів | Зупинка кількох сервісів через один | Між мікросервісами немає синхронних викликів; виклик PSP — з timeout 3 с і 2 повторами, після коміту транзакції; `GlobalExceptionFilter` повертає 502 замість зависання. |
| Дублікати подій (At-Least-Once) | Подвійна видача доступу | Idempotent Consumer: `processed_events` з `UNIQUE (event_id)` (алгоритм [А2](#2332-алгоритм-а2-idempotent-consumer-з-retry-та-dlq)). |
| «Отруйні» повідомлення | Блокування партиції | 5 повторів з експоненційною затримкою, далі — DLQ і ручна повторна публікація адміністратором. |
| Операційна вартість (FinOps) | Перевищення ресурсів одного хоста | Бюджет пам'яті: Kafka ≈ 1,5 ГБ, 4 × PostgreSQL ≈ 2 ГБ, Redis ≈ 0,5 ГБ, 5 сервісів × 256 МБ, Nginx, SeaweedFS, Prometheus/Grafana ≈ 1,5 ГБ — разом ≈ 7 ГБ із 16 ГБ. Чотири логічні БД можна розмістити в одному екземплярі PostgreSQL з окремими користувачами без зміни коду. |
| Складність налагодження розподілених сценаріїв | Довгий пошук причин збою | `X-Correlation-Id` у логах і заголовках подій, метрики consumer lag і розміру Outbox ([SRS-NFR-OBS-01](./srs.md#srs-nfr-obs-01), [SRS-NFR-OBS-02](./srs.md#srs-nfr-obs-02)). |

### 2.1.4. Патерни проєктування рівня коду

Стиль визначає взаємодію контейнерів; усередині кожного NestJS-сервісу застосовано такі патерни:

| Патерн | Де застосовано | Яку проблему вирішує | Вимоги |
| :--- | :--- | :--- | :--- |
| CQRS (Command / Query handlers) | `@nestjs/cqrs`: `CreateOrderCommand`, `ConfirmPaymentCommand`; Query-обробники Catalog Query Service | Сценарії зміни стану ізольовані від читання; кожен обробник має одну відповідальність і тестується окремо | [SRS-FUN-13](./srs.md#srs-fun-13), [SRS-FUN-11](./srs.md#srs-fun-11) |
| Mediator | `CommandBus` між контролером і обробником | Контролер не знає конкретного обробника; нові команди додаються без зміни контролера | — |
| Repository | `IOrderRepository`, `IAccessGrantRepository` | Доменний код не залежить від TypeORM і SQL | [SRS-NFR-MAINT-01](./srs.md#srs-nfr-maint-01) |
| Unit of Work | `TypeOrmUnitOfWork` | Замовлення і запис Outbox зберігаються атомарно в одній транзакції | [SRS-FUN-15](./srs.md#srs-fun-15) |
| Dependency Injection + Ports & Adapters | DI-контейнер NestJS, токени `ORDER_REPOSITORY`, `PAYMENT_GATEWAY` | Принцип інверсії залежностей; адаптери PSP і Kafka замінюються in-memory реалізаціями в тестах | [SRS-NFR-MAINT-01](./srs.md#srs-nfr-maint-01) |
| Adapter | `PspPaymentAdapter` (реалізації `LiqPayPaymentAdapter`, `EmulatorPaymentAdapter`, [ADR-004](./adr/0004-payment-provider-liqpay.md)) | Зміна PSP не зачіпає доменну логіку | [SRS-FUN-16](./srs.md#srs-fun-16) |
| State (через агрегат) | `Order Aggregate`: дозволені переходи `PENDING → PAID / EXPIRED / PAYMENT_FAILED` | Недопустимий перехід стану відхиляється доменною помилкою | [SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27) |
| Transactional Outbox | Course Service, Order Service | Атомарність «зміна даних + подія» без розподілених транзакцій | [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01) |
| Idempotent Consumer | Access Service, Catalog Query Service | Безпечна повторна доставка | [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02) |
| Retry + Dead Letter Queue | Усі консюмери Kafka | Ізоляція помилкових повідомлень | [SRS-FUN-20](./srs.md#srs-fun-20) |
| Chain of Responsibility | Конвеєр запиту NestJS: Guard → Interceptor → Pipe → Controller → Exception Filter | Наскрізні аспекти (безпека, валідація, логування) відокремлені від бізнес-логіки | [SRS-NFR-SEC-06](./srs.md#srs-nfr-sec-06) |

### 2.1.5. Журнал архітектурних рішень (ADR)

| ID | Рішення | Статус | Пов'язані вимоги |
| :--- | :--- | :--- | :--- |
| [ADR-001](./adr/0001-choice-of-technology.md) | Вибір брокера доменних подій — Apache Kafka замість RabbitMQ | Approved | [SRS-FUN-10](./srs.md#srs-fun-10), [SRS-FUN-19](./srs.md#srs-fun-19), [SRS-FUN-20](./srs.md#srs-fun-20), [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01), [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02) |

---

## 2.2. Контекстне та контейнерне моделювання системи (C4 Model)

<a id="diagram-level1"></a>

### 2.2.1. C4 Level 1 — System Context Diagram

```mermaid
flowchart TB
  student["<b>Студент / Покупець</b><br/>[Person]<br/>Шукає курси, оплачує замовлення,<br/>отримує доступ до матеріалів"]
  author["<b>Автор курсу</b><br/>[Person]<br/>Публікує курси та матеріали"]
  admin["<b>Адміністратор платформи</b><br/>[Person]<br/>Керує ролями, контролює Outbox/DLQ і метрики"]
  platform["<b>Платформа електронної комерції цифрових курсів</b><br/>[Software System: мікросервісна архітектура]<br/>5 незалежних NestJS-мікросервісів із власними БД,<br/>CQRS + Event-Driven (Apache Kafka)"]
  psp["<b>Платіжний провайдер LiqPay (PSP)</b><br/>[External System]<br/>Hosted Checkout, sandbox-режим,<br/>callback з підписом SHA1"]

  student -- "Каталог, замовлення, доступ<br/>[HTTPS / REST, JSON]" --> platform
  author -- "Керування курсами, завантаження файлів<br/>[HTTPS / REST, multipart/form-data]" --> platform
  admin -- "Адміністрування, моніторинг<br/>[HTTPS / REST, JSON]" --> platform
  platform -- "Перевірка статусу платежу<br/>[HTTPS / REST, action=status]" --> psp
  psp -- "Callback результату оплати<br/>[HTTPS POST, data + signature]" --> platform
  student -- "Введення платіжних даних<br/>[HTTPS, redirect]" --> psp

  class student,author,admin person
  class platform system
  class psp ext
  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff
  classDef ext fill:#999999,stroke:#6b6b6b,color:#fff
  classDef container fill:#438dd5,stroke:#2e6295,color:#fff
  classDef db fill:#438dd5,stroke:#2e6295,color:#fff
  classDef infra fill:#85bbf0,stroke:#5d82a8,color:#000
```

#### Опис елементів та зв'язків

| Елемент | Тип | Роль | Трасування |
| :--- | :--- | :--- | :--- |
| Студент / Покупець | Person | Пошук курсів, оформлення замовлення, отримання доступу до матеріалів. | [SRS-FUN-11](./srs.md#srs-fun-11), [SRS-FUN-13](./srs.md#srs-fun-13), [SRS-FUN-23](./srs.md#srs-fun-23) |
| Автор курсу | Person | Створення та редагування курсів, завантаження файлів матеріалів. | [SRS-FUN-07](./srs.md#srs-fun-07), [SRS-FUN-08](./srs.md#srs-fun-08) |
| Адміністратор платформи | Person | Керування ролями, контроль Outbox/DLQ, перегляд метрик. | [SRS-FUN-06](./srs.md#srs-fun-06), [SRS-FUN-25](./srs.md#srs-fun-25), [SRS-FUN-26](./srs.md#srs-fun-26) |
| Платформа | Software System (мікросервісна) | Межі системи згідно з [SRS, розділ 2.1](./srs.md#21-межі-системи-scope). Усередині — 5 незалежно розгортуваних мікросервісів (деталізація на Level 2). | — |
| Платіжний провайдер (PSP) | External System | Hosted Checkout та асинхронне повідомлення про результат оплати. Дані платіжних карток вводяться лише на сторінці PSP. | [SRS-FUN-16](./srs.md#srs-fun-16), [SRS-FUN-17](./srs.md#srs-fun-17), [SRS-NFR-SEC-07](./srs.md#srs-nfr-sec-07) |

| Зв'язок | Протокол | Призначення |
| :--- | :--- | :--- |
| Актори → Платформа | HTTPS / REST, JSON (multipart/form-data для файлів) | Усі сценарії користувача через Web SPA; TLS 1.3 ([SRS-NFR-SEC-01](./srs.md#srs-nfr-sec-01)). |
| Платформа → PSP | HTTPS / REST, `application/x-www-form-urlencoded` | Перевірка статусу платежу `action=status`; посилання на сторінку оплати формується локально ([SRS-FUN-16](./srs.md#srs-fun-16), [ADR-004](./adr/0004-payment-provider-liqpay.md)). |
| PSP → Платформа | HTTPS POST, `data` (Base64 JSON) + `signature` (Base64 SHA1) | Callback результату оплати ([SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05)). |
| Студент → PSP | HTTPS, redirect | Введення платіжних даних на стороні PSP ([SRS-NFR-SEC-07](./srs.md#srs-nfr-sec-07)). |

<a id="diagram-level2"></a>

### 2.2.2. C4 Level 2 — Container Diagram

Система побудована за **мікросервісною архітектурою**, а не як моноліт. Діаграма фіксує такі принципи декомпозиції:

- **Незалежне розгортання.** Кожен мікросервіс (Identity, Course, Catalog Query, Order, Access) — окремий NestJS-застосунок в окремому Docker-контейнері зі своїм циклом збірки та масштабування.
- **Database-per-service.** Кожен мікросервіс володіє власною базою даних (`identity_db`, `course_db`, `order_db`, `access_db`, `catalog_read_model`); прямий доступ одного сервісу до БД іншого заборонено.
- **Bounded contexts.** Межі сервісів збігаються з доменними контекстами: автентифікація, керування курсами, каталог, замовлення, доступ до матеріалів.
- **Лише два канали взаємодії:** синхронний REST через API Gateway (від клієнта) та асинхронні доменні події через Apache Kafka (між сервісами). Прямих синхронних викликів між бізнес-сервісами немає (виняток — читання публічного ключа JWKS).
- **CQRS на рівні сервісів:** Command side (Course, Order) і Query side (Catalog Query) — окремі мікросервіси з різними сховищами.

```mermaid
flowchart TB
  user["<b>Студент / Автор / Адміністратор</b><br/>[Person, браузер]"]
  psp["<b>Платіжний провайдер (PSP)</b><br/>[External System]"]

  gw["<b>API Gateway</b><br/>[Container: Nginx]<br/>єдина точка входу: TLS 1.3, rate limiting, маршрутизація"]
  spa["<b>Web SPA</b><br/>[Container: React, TypeScript]"]

  subgraph msIdentity["Мікросервіс Identity"]
    identity["<b>Identity Service</b><br/>[Container: NestJS]<br/>JWT RS256, JWKS, RBAC"]
    identityDb[("<b>identity_db</b><br/>[PostgreSQL 16]")]
  end

  subgraph msCourse["Мікросервіс Course · Command"]
    course["<b>Course Service</b><br/>[Container: NestJS]<br/>зміна курсів + Outbox"]
    courseDb[("<b>course_db</b><br/>[PostgreSQL 16]")]
  end

  subgraph msCatalog["Мікросервіс Catalog · Query"]
    query["<b>Catalog Query Service</b><br/>[Container: NestJS]<br/>пошук, проєкція подій"]
    readDb[("<b>catalog_read_model</b><br/>[Redis 7]")]
  end

  subgraph msOrder["Мікросервіс Order · Command"]
    order["<b>Order Service</b><br/>[Container: NestJS]<br/>замовлення, вебхук + Outbox"]
    orderDb[("<b>order_db</b><br/>[PostgreSQL 16]")]
  end

  subgraph msAccess["Мікросервіс Access"]
    access["<b>Access Service</b><br/>[Container: NestJS]<br/>Idempotent Consumer"]
    accessDb[("<b>access_db</b><br/>[PostgreSQL 16]")]
  end

  kafka[["<b>Event Bus</b> [Container: Apache Kafka, KRaft]<br/>топіки course.events · order.events · *.dlq"]]
  minio[("<b>Object Storage</b><br/>[SeaweedFS, S3 API]")]
  obs["<b>Observability</b><br/>[Prometheus + Grafana]"]

  user -- "HTTPS / REST, JSON · TLS 1.3" --> gw
  psp -- "Callback: HTTPS POST, data + signature" --> gw
  gw -- "HTTP: статика" --> spa
  gw -- "/api/auth/* · REST" --> identity
  gw -- "/api/courses/* · REST" --> course
  gw -- "/api/catalog/* · REST" --> query
  gw -- "/api/orders/*, /api/webhooks/psp · REST" --> order
  gw -- "/api/access/* · REST" --> access
  order -- "Checkout: HTTPS / REST" --> psp

  identity -- "SQL / TCP 5432" --> identityDb
  course -- "SQL / TCP 5432" --> courseDb
  query -- "RESP / TCP 6379" --> readDb
  order -- "SQL / TCP 5432" --> orderDb
  access -- "SQL / TCP 5432" --> accessDb

  course -- "pub CourseUpserted" --> kafka
  query -- "sub course.events" --> kafka
  order -- "pub OrderCreated, PaymentConfirmed<br/>sub course.events" --> kafka
  access -- "sub order.events, course.events" --> kafka
  course -- "upload · S3 API" --> minio
  access -- "presigned URL · S3 API" --> minio
  obs -. "scrape /metrics усіх сервісів · HTTP" .-> gw

  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef ext fill:#999999,stroke:#6b6b6b,color:#fff
  classDef svc fill:#438dd5,stroke:#2e6295,color:#fff
  classDef edge fill:#1168bd,stroke:#0b4884,color:#fff
  classDef db fill:#2e6295,stroke:#1d3f61,color:#fff
  classDef bus fill:#f6c26b,stroke:#b07d1e,color:#000
  classDef infra fill:#85bbf0,stroke:#5d82a8,color:#000
  class user person
  class psp ext
  class gw,spa edge
  class identity,course,order,query,access svc
  class identityDb,courseDb,orderDb,accessDb,readDb db
  class kafka bus
  class minio,obs infra
  style msCourse fill:#eaf3fb,stroke:#2e6295
  style msOrder fill:#eaf3fb,stroke:#2e6295
  style msCatalog fill:#eefaee,stroke:#4f8a4b
  style msIdentity fill:#f5f5f5,stroke:#8c8c8c
  style msAccess fill:#f5f5f5,stroke:#8c8c8c
```

#### Опис контейнерів

| Контейнер | Технологія | Відповідальність | Реалізує вимоги |
| :--- | :--- | :--- | :--- |
| Web SPA | React, TypeScript, React Query, Tailwind CSS | UI студента, автора та адмін-панель; зберігає access token у пам'яті, refresh token — у cookie `HttpOnly; Secure; SameSite=Strict`. | [SRS-FUN-11](./srs.md#srs-fun-11), [SRS-FUN-25](./srs.md#srs-fun-25) |
| API Gateway | Nginx | Єдина точка входу: TLS 1.3 termination, rate limiting (`limit_req`), маршрутизація за префіксом шляху, роздача статики SPA, генерація `X-Correlation-Id`. | [SRS-NFR-SEC-01](./srs.md#srs-nfr-sec-01), [SRS-NFR-SEC-04](./srs.md#srs-nfr-sec-04), [SRS-NFR-OBS-02](./srs.md#srs-nfr-obs-02) |
| Identity Service | NestJS | Реєстрація, видача та ротація JWT RS256, JWKS-endpoint, RBAC, анонімізація за GDPR. | [SRS-FUN-01](./srs.md#srs-fun-01)…[SRS-FUN-06](./srs.md#srs-fun-06), [SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02), [SRS-NFR-SEC-03](./srs.md#srs-nfr-sec-03) |
| Course Service | NestJS (Command side) | Зміна курсів авторами, завантаження файлів у SeaweedFS, запис `CourseUpserted` в Outbox. | [SRS-FUN-07](./srs.md#srs-fun-07), [SRS-FUN-08](./srs.md#srs-fun-08), [SRS-FUN-09](./srs.md#srs-fun-09) |
| Catalog Query Service | NestJS (Query side) | Проєкція `course.events` у read-модель Redis; пошук і фільтрація без звернення до PostgreSQL. | [SRS-FUN-10](./srs.md#srs-fun-10), [SRS-FUN-11](./srs.md#srs-fun-11), [SRS-FUN-12](./srs.md#srs-fun-12), [SRS-NFR-PERF-02](./srs.md#srs-nfr-perf-02) |
| Order Service | NestJS (Command side) | Життєвий цикл замовлення, інтеграція з PSP, Transactional Outbox, Outbox Relay. Деталізація — [C4 Level 3](#diagram-level3). | [SRS-FUN-13](./srs.md#srs-fun-13)…[SRS-FUN-19](./srs.md#srs-fun-19), [SRS-NFR-PERF-03](./srs.md#srs-nfr-perf-03) |
| Access Service | NestJS | Idempotent Consumer `PaymentConfirmed` (таблиця `processed_events` з `UNIQUE(event_id)` в `access_db`), Access Grant, presigned URL. | [SRS-FUN-21](./srs.md#srs-fun-21)…[SRS-FUN-24](./srs.md#srs-fun-24), [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02) |
| Event Bus | Apache Kafka 4.x (KRaft) | Топіки `course.events`, `order.events`, `*.dlq`; 3 партиції, ключ `aggregateId`. Рішення — [ADR-001](./adr/0001-choice-of-technology.md). | [SRS-FUN-19](./srs.md#srs-fun-19), [SRS-FUN-20](./srs.md#srs-fun-20), [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01), [SRS-NFR-SCAL-02](./srs.md#srs-nfr-scal-02) |
| identity_db, course_db, order_db, access_db | PostgreSQL 16 | Окрема база даних кожного мікросервісу (database-per-service); кожен сервіс має власні облікові дані й міграції. | [SRS-NFR-REL-05](./srs.md#srs-nfr-rel-05) |
| catalog_read_model | Redis 7 | Read-модель каталогу (Hash + Sorted Set для фільтрів); належить лише Catalog Query Service. | [SRS-FUN-10](./srs.md#srs-fun-10) |
| Object Storage | SeaweedFS (S3 API, [ADR-003](./adr/0003-object-storage-seaweedfs.md)) | Приватний bucket з файлами матеріалів; доступ лише за presigned URL. | [SRS-FUN-08](./srs.md#srs-fun-08), [SRS-FUN-23](./srs.md#srs-fun-23) |
| Observability | Prometheus, Grafana | Збір метрик `/metrics` усіх сервісів і Kafka (consumer lag), дашборди для адміністратора. | [SRS-NFR-OBS-01](./srs.md#srs-nfr-obs-01), [SRS-NFR-PERF-04](./srs.md#srs-nfr-perf-04) |

#### Специфікація протоколів взаємодії

| Від → До | Протокол / порт | Примітка |
| :--- | :--- | :--- |
| Браузер → API Gateway | HTTPS (TLS 1.3) / 443, REST, JSON | Rate limiting: 20 req/s на IP; 5 req/хв на IP для `/api/auth/login`. |
| API Gateway → сервіси | HTTP/1.1 / 3000, REST, JSON | Внутрішня мережа Docker; заголовок `X-Correlation-Id`. |
| PSP → API Gateway | HTTPS POST / 443 | Форма `data` + `signature` передається в Order Service без змін для перевірки підпису. |
| Order Service → PSP | HTTPS / 443, REST | Лише запит статусу `action=status`: timeout 3 с, 2 повтори. |
| Кожен сервіс → власна БД | SQL / TCP 5432 (TypeORM, пул з'єднань) | Сервіс підключається лише до своєї бази. |
| Course, Order → Kafka | Kafka protocol / TCP 9092 | Лише через Outbox Relay; `acks=all`, idempotent producer. |
| Kafka → Catalog Query, Order, Access | Kafka protocol / TCP 9092 | Consumer groups `catalog-query`, `order-price-snapshot`, `access` (Access споживає `order.events` і `course.events` для знімка файлів). |
| Catalog Query → Redis | RESP / TCP 6379 | — |
| Course, Access → SeaweedFS | S3 API / HTTP 8333 | Upload (Course), генерація presigned URL (Access). |
| Браузер → SeaweedFS | HTTPS GET, presigned URL (на діаграмі не показано) | Строк дії 15 хв ([SRS-FUN-23](./srs.md#srs-fun-23)). |
| Сервіси → Identity Service | HTTP / JWKS (`/.well-known/jwks.json`) | Кешування публічного ключа на 10 хв; на діаграмі не показано для читабельності. |
| Prometheus → Gateway і всі сервіси | HTTP / Prometheus exposition format | Scrape кожні 15 с; на діаграмі показано один зв'язок. |

---

<a id="diagram-level3"></a>

## 2.3. Компонентне моделювання та серверне ядро критичного сервісу

### 2.3.1. C4 Level 3 — Component Diagram (Order Service)

**Обраний сервіс:** мікросервіс Order Service (NestJS, TypeScript) із власною БД `order_db`. Обґрунтування вибору: сервіс одночасно виконує фінансову транзакцію, інтегрується із зовнішнім PSP, приймає вебхуки з неперевіреного периметра та є джерелом подій `OrderCreated` і `PaymentConfirmed`, від яких залежить видача доступу. Відмова або дефект цього сервісу безпосередньо порушує [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01) та [SRS-NFR-PERF-03](./srs.md#srs-nfr-perf-03).

```mermaid
flowchart TB
  gw["<b>API Gateway</b><br/>[Container: Nginx]"]
  kafkaIn[["<b>Event Bus</b><br/>[Apache Kafka]<br/>topic course.events"]]

  subgraph os["Мікросервіс Order Service [Container: NestJS, TypeScript] · окремий Docker-контейнер"]
    jwt["<b>JwtAuthGuard + RolesGuard</b><br/>[Guard]<br/>перевірка RS256, RBAC: STUDENT"]
    sig["<b>PspSignatureGuard</b><br/>[Guard]<br/>Base64(SHA1(key + data + key))"]
    obsi["<b>CorrelationId & Metrics Interceptor</b><br/>[Interceptor]<br/>X-Correlation-Id, histogram"]
    val["<b>ValidationPipe</b><br/>[Pipe, class-validator]<br/>whitelist, forbidNonWhitelisted"]
    ctrl["<b>OrdersController</b><br/>[Inbound: REST Controller]<br/>POST /orders, GET /orders/:id"]
    wh["<b>PaymentWebhookController</b><br/>[Inbound: REST Controller]<br/>POST /webhooks/psp"]
    cons["<b>CourseEventsConsumer</b><br/>[Inbound: Kafka Consumer]<br/>оновлення знімка ціни"]
    err["<b>GlobalExceptionFilter</b><br/>[Exception Filter]<br/>DomainError → 400/404/409,<br/>інші → 500 без stack trace"]

    bus["<b>CommandBus</b><br/>[Application: Mediator, @nestjs/cqrs]"]
    create["<b>CreateOrderHandler</b><br/>[Application: Command Handler]"]
    confirm["<b>ConfirmPaymentHandler</b><br/>[Application: Command Handler]"]
    expire["<b>ExpireOrdersJob</b><br/>[Application: Scheduler, 1 хв]"]
    recon["<b>ReconcilePaymentsJob</b><br/>[Application: Scheduler, 1 хв]<br/>звірка статусів з PSP"]

    agg["<b>Order Aggregate</b><br/>[Domain: Entity]<br/>PENDING → PAID / EXPIRED / PAYMENT_FAILED,<br/>генерує доменні події"]
    ports["<b>Ports</b><br/>[Domain: Interfaces]<br/>IOrderRepository, IUnitOfWork,<br/>IPaymentGateway, ICoursePriceReader"]

    uow["<b>TypeOrmUnitOfWork</b><br/>[Outbound Adapter]<br/>order + outbox в одній транзакції"]
    pspa["<b>PspPaymentAdapter</b><br/>[Outbound Adapter: LiqPay / емулятор]<br/>checkout локально, status API 3 с"]
    price["<b>CoursePriceReader</b><br/>[Outbound Adapter]<br/>таблиця course_snapshot"]
    relay["<b>OutboxRelay</b><br/>[Background Worker]<br/>poll 500 мс, batch 100"]
    producer["<b>KafkaProducerAdapter</b><br/>[Outbound Adapter: kafka-javascript]<br/>acks=all, idempotent=true"]
  end

  pg[("<b>order_db</b><br/>[PostgreSQL 16]<br/>власна БД мікросервісу")]
  psp["<b>PSP</b><br/>[External System]"]
  kafkaOut[["<b>Event Bus</b><br/>[Apache Kafka]<br/>topic order.events"]]
  identity["<b>Identity Service</b><br/>[інший мікросервіс, JWKS endpoint]"]

  gw -- "POST /orders<br/>[REST / HTTP/1.1]" --> jwt
  gw -- "POST /webhooks/psp<br/>[REST / HTTP/1.1]" --> sig
  jwt -. "публічний ключ, кеш 10 хв<br/>[HTTP / JWKS]" .-> identity
  jwt --> obsi
  sig --> obsi
  obsi --> val
  val -- "CreateOrderDto" --> ctrl
  val -- "PspWebhookDto" --> wh
  kafkaIn -- "[Kafka protocol / TCP 9092]" --> cons

  ctrl -- "execute(CreateOrderCommand)" --> bus
  wh -- "execute(ConfirmPaymentCommand)" --> bus
  bus -- "dispatch" --> create & confirm
  ctrl & wh -. "виняток" .-> err

  create & confirm & expire & recon -- "бізнес-правила" --> agg
  create & confirm & expire & recon -- "DI через інтерфейси" --> ports
  cons -- "DI: ICoursePriceReader" --> ports

  uow & pspa & price -. "implements" .-> ports
  uow -- "BEGIN; INSERT order; INSERT outbox; COMMIT<br/>[SQL / TCP 5432]" --> pg
  price -- "[SQL / TCP 5432]" --> pg
  pspa -- "action=status<br/>[HTTPS / REST]" --> psp
  relay -- "SELECT … FOR UPDATE SKIP LOCKED<br/>[SQL / TCP 5432]" --> pg
  relay -- "publish(event)" --> producer
  producer -- "OrderCreated, PaymentConfirmed<br/>[Kafka protocol / TCP 9092]" --> kafkaOut

  classDef ext fill:#999,stroke:#6b6b6b,color:#fff
  classDef inb fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef sec fill:#f6c26b,stroke:#b07d1e,color:#000
  classDef appl fill:#c9a6e8,stroke:#7c55a0,color:#000
  classDef dom fill:#9fd49b,stroke:#4f8a4b,color:#000
  classDef out fill:#d9d9d9,stroke:#8c8c8c,color:#000
  class gw,psp,kafkaIn,kafkaOut,pg,identity ext
  class ctrl,wh,cons inb
  class jwt,sig,val,err,obsi sec
  class bus,create,confirm,expire,recon appl
  class agg,ports dom
  class uow,pspa,price,relay,producer out
```

#### Опис компонентів

| Компонент | Шар | Роль | Взаємодія |
| :--- | :--- | :--- | :--- |
| JwtAuthGuard + RolesGuard | Cross-cutting (Guard) | Перевірка підпису RS256 і строку дії JWT; перевірка ролі `STUDENT` для `POST /orders`. | Декоратор `@UseGuards`; публічний ключ — з JWKS Identity Service ([SRS-FUN-04](./srs.md#srs-fun-04), [SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02)). |
| PspSignatureGuard | Cross-cutting (Guard) | Перевірка підпису callback LiqPay `Base64(SHA1(private_key + data + private_key))`; відхилення — HTTP 401 ([ADR-004](./adr/0004-payment-provider-liqpay.md)). | `@UseGuards` на `PaymentWebhookController` ([SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05)). |
| CorrelationId & Metrics Interceptor | Cross-cutting (Interceptor) | Прокидання `X-Correlation-Id` у логи та заголовки подій; гістограма `http_request_duration_seconds`. | Глобальний `APP_INTERCEPTOR` ([SRS-NFR-OBS-01](./srs.md#srs-nfr-obs-01), [SRS-NFR-OBS-02](./srs.md#srs-nfr-obs-02)). |
| ValidationPipe | Cross-cutting (Pipe) | Валідація DTO (`class-validator`), відхилення невідомих полів — HTTP 400. | Глобальний pipe ([SRS-NFR-SEC-06](./srs.md#srs-nfr-sec-06)). |
| GlobalExceptionFilter | Cross-cutting (Filter) | Відображення доменних помилок у коди HTTP (`OrderAlreadyExists` → 409); приховування stack trace. | Глобальний `APP_FILTER` ([SRS-FUN-14](./srs.md#srs-fun-14)). |
| OrdersController | Inbound | REST-адаптер: перетворює DTO на `CreateOrderCommand`. Не містить бізнес-логіки й не звертається до БД. | `CommandBus.execute()` |
| PaymentWebhookController | Inbound | REST-адаптер вебхука: перетворює DTO на `ConfirmPaymentCommand`. | `CommandBus.execute()` |
| CourseEventsConsumer | Inbound | Kafka-консюмер `course.events`: оновлює локальний знімок ціни курсу (таблиця `course_snapshot`), що усуває синхронну залежність від Catalog Query Service ([SRS-NFR-REL-03](./srs.md#srs-nfr-rel-03)). | Порт `ICoursePriceReader` |
| CommandBus | Application | Mediator (`@nestjs/cqrs`): маршрутизація команд до обробників. | Патерн Mediator |
| CreateOrderHandler | Application | Сценарій створення замовлення: перевірка дубліката, фіксація ціни, збереження замовлення та події в одній транзакції, формування підписаного посилання на сторінку оплати PSP. | Порти `IUnitOfWork`, `ICoursePriceReader`, `IPaymentGateway` ([SRS-FUN-13](./srs.md#srs-fun-13), [SRS-FUN-15](./srs.md#srs-fun-15), [SRS-FUN-16](./srs.md#srs-fun-16)) |
| ConfirmPaymentHandler | Application | Обробка вебхука PSP: переходи `PENDING / EXPIRED / PAYMENT_FAILED → PAID`, `PENDING → PAYMENT_FAILED`, запис `PaymentConfirmed` в Outbox; повторна доставка ігнорується. Алгоритм — [А3](#2333-алгоритм-а3-обробка-callback-liqpay). | Порт `IUnitOfWork` ([SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27)) |
| ExpireOrdersJob | Application | Переведення замовлень `PENDING` старших за 30 хв у `EXPIRED`. | `@nestjs/schedule` ([SRS-FUN-18](./srs.md#srs-fun-18)) |
| ReconcilePaymentsJob | Application | Раз на хвилину запитує статус замовлень `PENDING` (старших за 2 хв) і `EXPIRED` (за 24 год) через `IPaymentGateway` і передає результат у `ConfirmPaymentHandler`; закриває випадки втраченого callback. | `@nestjs/schedule` ([SRS-FUN-17](./srs.md#srs-fun-17), [ADR-004](./adr/0004-payment-provider-liqpay.md)) |
| Order Aggregate | Domain | Інваріанти та переходи станів; генерує доменні події. Не залежить від NestJS, TypeORM і Kafka. | Чистий TypeScript |
| Ports | Domain | Інтерфейси `IOrderRepository`, `IUnitOfWork`, `IPaymentGateway`, `ICoursePriceReader`. | Dependency Inversion Principle: application-шар залежить від абстракцій, адаптери їх реалізують. |
| TypeOrmUnitOfWork | Outbound | Транзакція `order + outbox` через `QueryRunner` ([SRS-FUN-15](./srs.md#srs-fun-15)). | SQL / TCP 5432 |
| PspPaymentAdapter | Outbound | HTTP-клієнт PSP: timeout 3 с, 2 повтори, `Idempotency-Key`. Викликається після коміту транзакції, щоб мережевий виклик не утримував з'єднання з БД. | HTTPS / REST |
| CoursePriceReader | Outbound | Читання знімка ціни з `course_snapshot`. | SQL / TCP 5432 |
| OutboxRelay | Background Worker | Вибірка неопублікованих записів `SELECT … FOR UPDATE SKIP LOCKED` (безпечно для кількох реплік), публікація, позначка `published_at` ([SRS-FUN-19](./srs.md#srs-fun-19)). | SQL / TCP 5432 |
| KafkaProducerAdapter | Outbound | Продюсер `@confluentinc/kafka-javascript` ([ADR-002](./adr/0002-kafka-client-library.md)) з `acks=all`, `idempotent=true`, ключ партиції `orderId`. | Kafka protocol / TCP 9092 ([ADR-001](./adr/0001-choice-of-technology.md)) |

#### Принципи, дотримані на рівні компонентів

- **Clean Architecture:** залежності спрямовані всередину (Inbound → Application → Domain ← Outbound). Контролери не мають доступу до репозиторіїв.
- **Dependency Inversion (SOLID-D):** обробники отримують порти через DI-контейнер NestJS (`@Inject(ORDER_REPOSITORY)`); адаптери TypeORM, PSP та Kafka замінюються в тестах на in-memory реалізації.
- **Single Responsibility (SOLID-S):** публікація подій винесена з обробників у `OutboxRelay`; обробник не знає про Kafka.
- **Request pipeline NestJS:** Guard → Interceptor → Pipe → Controller → Exception Filter.

### 2.3.2. Архітектура серверного ядра (Inbound → Core → Outbound)

Кожен мікросервіс побудовано за однаковою схемою Clean Architecture (Ports & Adapters). Нижче її описано на прикладі Order Service; інші сервіси відрізняються лише набором адаптерів.

**Структура модуля.** Код сервісу поділено на чотири шари, що відповідають каталогам `src/orders/`:

| Шар | Каталог | Вміст | Від чого може залежати |
| :--- | :--- | :--- | :--- |
| Inbound (вхідні адаптери) | `api/` | `OrdersController`, `PaymentWebhookController`, `CourseEventsConsumer`, DTO з декораторами `class-validator` | Application |
| Application (сценарії) | `application/` | `CreateOrderHandler`, `ConfirmPaymentHandler`, `ExpireOrdersJob`, команди | Domain |
| Domain (ядро) | `domain/` | `Order Aggregate`, value objects `Money`, `OrderStatus`, доменні події, інтерфейси портів | Ні від чого (чистий TypeScript) |
| Outbound (вихідні адаптери) | `infrastructure/` | `TypeOrmUnitOfWork`, `PspPaymentAdapter`, `CoursePriceReader`, `OutboxRelay`, `KafkaProducerAdapter` | Domain (реалізує порти) |

Правило залежностей перевіряється статично: ESLint-правило `import/no-restricted-paths` забороняє імпорт `infrastructure/` і `api/` із `domain/` та `application/` ([SRS-NFR-MAINT-02](./srs.md#srs-nfr-maint-02)).

**Inbound — прийом і перевірка запиту.** Запит від API Gateway проходить конвеєр NestJS у фіксованому порядку:

1. `JwtAuthGuard` перевіряє підпис RS256 і строк дії access token, `RolesGuard` — роль із claim `role` (для вебхука замість них працює `PspSignatureGuard`). Помилка — 401 або 403 без звернення до БД.
2. `CorrelationId & Metrics Interceptor` бере `X-Correlation-Id` від Gateway (або генерує UUID), додає його в контекст логера та запускає таймер гістограми.
3. `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`) перетворює JSON на DTO і відхиляє невідомі поля — 400.
4. Контролер перетворює DTO на команду. Ідентифікатор користувача береться лише з JWT (`sub`), а не з тіла запиту: `new CreateOrderCommand(user.sub, dto.courseId, idempotencyKey)`. Контролер не містить бізнес-правил і не звертається до репозиторіїв.

Kafka-консюмер (`CourseEventsConsumer`) — теж вхідний адаптер: він перевіряє `eventId` у `processed_events` і викликає application-сервіс, як і контролер.

**Core — бізнес-логіка.** `CommandBus` передає команду обробнику. Обробник виконує сценарій:

1. читає знімок ціни курсу через порт `ICoursePriceReader`;
2. перевіряє інваріанти через агрегат: курс опубліковано, у користувача немає доступу або активного замовлення (інакше доменна помилка `OrderAlreadyExists`);
3. створює агрегат `Order` у статусі `PENDING` з фіксованою ціною і строком дії 30 хв; агрегат реєструє доменну подію `OrderCreated`;
4. через `IUnitOfWork` зберігає агрегат і його події в одній транзакції.

Агрегат не знає про HTTP, TypeORM чи Kafka, тому доменні правила покриваються швидкими unit-тестами без контейнерів ([SRS-NFR-MAINT-01](./srs.md#srs-nfr-maint-01)).

**Outbound — інфраструктура.** Вихідні адаптери реалізують порти домену:

- `TypeOrmUnitOfWork` відкриває транзакцію `QueryRunner` і виконує `INSERT orders` та `INSERT outbox` атомарно (`READ COMMITTED`, timeout 5 с);
- `PspPaymentAdapter` викликається **після** коміту, щоб мережевий виклик не утримував з'єднання з БД; timeout 3 с, 2 повтори з тим самим ключем ідемпотентності `orderId`;
- `OutboxRelay` — окремий фоновий процес, який кожні 500 мс публікує записи Outbox через `KafkaProducerAdapter` (`acks=all`, `idempotent=true`).

**Обробка помилок.** Доменні помилки — це типізовані класи (`CourseNotFound`, `OrderAlreadyExists`). `GlobalExceptionFilter` перетворює їх на відповіді RFC 9457 із кодами 404 і 409 відповідно. Недопустимий перехід стану у вебхуку не є помилкою клієнта: алгоритм [А3](#2333-алгоритм-а3-обробка-callback-liqpay) лише фіксує його в `order_status_history` і повертає 204. Помилки PSP перетворюються на 502, усі інші — на 500 без stack trace і внутрішніх повідомлень; повний опис помилки записується лише в лог з `correlationId`.

**Наскрізний приклад — `POST /orders`.** `Nginx` → `JwtAuthGuard` / `RolesGuard` → `Interceptor` → `ValidationPipe` → `OrdersController` → `CommandBus` → `CreateOrderHandler` → `Order Aggregate` → `TypeOrmUnitOfWork` (COMMIT `orders` + `outbox`) → `PspPaymentAdapter` → відповідь 201 з `checkoutUrl`. Асинхронно: `OutboxRelay` → Kafka `order.events`. Час відповіді без урахування PSP обмежено p95 ≤ 250 мс ([SRS-NFR-PERF-03](./srs.md#srs-nfr-perf-03)).

### 2.3.3. Алгоритми критичних вузлів

Алгоритми записано за правилами нормоконтролю: присвоювання — `:=`, порівняння — `=`, `≠`, `≤`, `≥`; логічні зв'язки — `AND`, `OR`, `NOT`; елементи колекцій — `Batch[i]`. Блок-схеми: термінатор — овал, процес — прямокутник, рішення — ромб, ввід/вивід — паралелограм.

#### 2.3.3.1. Алгоритм А1. Outbox Relay

**Призначення.** Гарантована публікація подій з таблиці `outbox` у Kafka ([SRS-FUN-19](./srs.md#srs-fun-19), [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01)). Викликається планувальником кожні 500 мс у Course Service і Order Service.

1. `N := 100; MaxAttempts := 10; Now := CurrentTime()`.
2. `BEGIN TRANSACTION`.
3. `Batch := SELECT * FROM outbox WHERE published_at IS NULL AND next_attempt_at ≤ Now ORDER BY created_at LIMIT N FOR UPDATE SKIP LOCKED`.
4. Якщо `DbError = TRUE`, то `ROLLBACK`, запис у журнал, кінець.
5. `n := Count(Batch)`. Якщо `n = 0`, то `COMMIT`, кінець.
6. `i := 1`. Поки `i ≤ n`:
   - `Ack := KafkaSend(Topic(Batch[i].event_type), key := Batch[i].aggregate_id, value := Batch[i].payload, timeout := 5 с)`;
   - якщо `Ack = TRUE`, то `Batch[i].published_at := Now; i := i + 1`;
   - інакше `Batch[i].attempts := Batch[i].attempts + 1; Batch[i].next_attempt_at := Now + MIN(2^Batch[i].attempts, 60) с`; якщо `Batch[i].attempts ≥ MaxAttempts`, то `Alert('OUTBOX_STUCK', Batch[i].id)`; вихід із циклу.
7. `COMMIT`, кінець.

```mermaid
graph TD
  S(["Початок: OutboxRelay.RunOnce()"])
  P1["N := 100; MaxAttempts := 10; Now := CurrentTime()"]
  P2["BEGIN TRANSACTION"]
  IO1[/"Batch := SELECT * FROM outbox WHERE published_at IS NULL AND next_attempt_at ≤ Now ORDER BY created_at LIMIT N FOR UPDATE SKIP LOCKED"/]
  D0{"DbError = TRUE ?"}
  P0["ROLLBACK; Log(DbError)"]
  P3["n := Count(Batch)"]
  D1{"n = 0 ?"}
  P4["i := 1"]
  D2{"i ≤ n ?"}
  IO2[/"Ack := KafkaSend(Topic(Batch[i].event_type), key := Batch[i].aggregate_id, value := Batch[i].payload, timeout := 5 с)"/]
  D3{"Ack = TRUE ?"}
  P5["Batch[i].published_at := Now"]
  P6["i := i + 1"]
  P7["Batch[i].attempts := Batch[i].attempts + 1; Batch[i].next_attempt_at := Now + MIN(2^Batch[i].attempts, 60) с"]
  D4{"Batch[i].attempts ≥ MaxAttempts ?"}
  P8["Alert('OUTBOX_STUCK', Batch[i].id)"]
  P9["COMMIT"]
  E(["Кінець"])

  S --> P1 --> P2 --> IO1 --> D0
  D0 -- "Так" --> P0 --> E
  D0 -- "Ні" --> P3 --> D1
  D1 -- "Так" --> P9
  D1 -- "Ні" --> P4 --> D2
  D2 -- "Ні" --> P9
  D2 -- "Так" --> IO2 --> D3
  D3 -- "Так" --> P5 --> P6 --> D2
  D3 -- "Ні" --> P7 --> D4
  D4 -- "Так" --> P8 --> P9
  D4 -- "Ні" --> P9
  P9 --> E
```

| Крайовий випадок | Поведінка |
| :--- | :--- |
| Порожня вибірка | `n = 0` → `COMMIT` без звернення до Kafka. |
| Kafka недоступна | Подія залишається в `outbox`, затримка до наступної спроби зростає до 60 с; втрати подій немає. |
| Порядок подій агрегата | Після першої невдачі цикл переривається: пізніші події не публікуються раніше за ранішу. |
| Кілька реплік сервісу | `FOR UPDATE SKIP LOCKED` виключає подвійну публікацію одного запису. |
| Помилка БД | `ROLLBACK`; Kafka могла отримати частину подій — дублікати відсікає Idempotent Consumer ([А2](#2332-алгоритм-а2-idempotent-consumer-з-retry-та-dlq)). |
| Нескінченний цикл | Неможливий: `i` зростає до `n ≤ N`, при невдачі цикл переривається. |

#### 2.3.3.2. Алгоритм А2. Idempotent Consumer з Retry та DLQ

**Призначення.** Видача доступу після `PaymentConfirmed` рівно один раз за умови At-Least-Once доставки ([SRS-FUN-20…22](./srs.md#srs-fun-20), [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02)). Виконується в Access Service.

1. Вхід: повідомлення `M` з топіка `order.events`.
2. Якщо `M.value = NULL OR NOT ValidSchema(M.value)`, то `DlqSend('order.events.dlq', M, reason := 'INVALID_SCHEMA')`, `CommitOffset(M)`, кінець.
3. `E := Deserialize(M.value)`. Якщо `E.type ≠ 'PaymentConfirmed'`, то `CommitOffset(M)`, кінець.
4. `Failures := 0; MaxRetries := 5`.
5. `BEGIN; Inserted := INSERT INTO processed_events(event_id) VALUES (E.eventId) ON CONFLICT DO NOTHING`.
6. Якщо `Inserted = 0` (дублікат), то `ROLLBACK`, `CommitOffset(M)`, кінець.
7. `INSERT INTO access_grants(user_id := E.userId, course_id := E.courseId, order_id := E.orderId, status := 'ACTIVE') ON CONFLICT DO NOTHING; COMMIT`.
8. Якщо `DbError = FALSE`, то `CommitOffset(M)`, кінець.
9. `ROLLBACK; Failures := Failures + 1`. Якщо `Failures ≤ MaxRetries`, то `Sleep(2^(Failures − 1) с)` і перехід до кроку 5 (затримки 1, 2, 4, 8, 16 с).
10. `Sent := DlqSend('order.events.dlq', M, reason := LastError)`. Якщо `Sent = TRUE`, то `CommitOffset(M)`; інакше offset не фіксується і `M` буде доставлено повторно. Кінець.

```mermaid
graph TD
  S(["Початок: AccessService.OnMessage(M)"])
  IO1[/"Вхід: повідомлення M з топіка order.events"/]
  D1{"M.value = NULL OR NOT ValidSchema(M.value) ?"}
  P1["DlqSend('order.events.dlq', M, reason := 'INVALID_SCHEMA')"]
  P2["E := Deserialize(M.value)"]
  D2{"E.type = 'PaymentConfirmed' ?"}
  P3["Failures := 0; MaxRetries := 5"]
  P4["BEGIN TRANSACTION; Inserted := INSERT INTO processed_events(event_id) VALUES (E.eventId) ON CONFLICT DO NOTHING"]
  D3{"DbError = TRUE ?"}
  D4{"Inserted = 0 ?"}
  P5["ROLLBACK"]
  P6["INSERT INTO access_grants(user_id := E.userId, course_id := E.courseId, order_id := E.orderId, status := 'ACTIVE') ON CONFLICT DO NOTHING; COMMIT"]
  D5{"DbError = TRUE ?"}
  P7["ROLLBACK; Failures := Failures + 1"]
  D6{"Failures ≤ MaxRetries ?"}
  P8["Delay := 2^(Failures − 1) с; Sleep(Delay)"]
  IO2[/"Sent := DlqSend('order.events.dlq', M, reason := LastError)"/]
  D7{"Sent = TRUE ?"}
  P9["CommitOffset(M)"]
  P10["Offset не фіксується: повторна доставка M після перезапуску"]
  E(["Кінець"])

  S --> IO1 --> D1
  D1 -- "Так" --> P1 --> P9
  D1 -- "Ні" --> P2 --> D2
  D2 -- "Ні" --> P9
  D2 -- "Так" --> P3 --> P4 --> D3
  D3 -- "Так" --> P7
  D3 -- "Ні" --> D4
  D4 -- "Так" --> P5 --> P9
  D4 -- "Ні" --> P6 --> D5
  D5 -- "Ні" --> P9
  D5 -- "Так" --> P7 --> D6
  D6 -- "Так" --> P8 --> P4
  D6 -- "Ні" --> IO2 --> D7
  D7 -- "Так" --> P9
  D7 -- "Ні" --> P10 --> E
  P9 --> E
```

| Крайовий випадок | Поведінка |
| :--- | :--- |
| Повторна доставка `M` | `Inserted = 0` → подія пропускається без змін. |
| Порожнє або невалідне повідомлення | Одразу в DLQ (poison message не блокує партицію). |
| Тимчасова недоступність БД | До 5 повторів, сумарна затримка 31 с. |
| Постійна помилка | Подія в `order.events.dlq`; повторна публікація адміністратором ([SRS-FUN-26](./srs.md#srs-fun-26)). |
| DLQ недоступна | Offset не фіксується — подія не втрачається. |
| Користувач уже має доступ | `ON CONFLICT DO NOTHING` за `UNIQUE (user_id, course_id)`. |

#### 2.3.3.3. Алгоритм А3. Обробка callback LiqPay

**Призначення.** Підтвердження оплати замовлення ([SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27), [SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05)). Виконується в Order Service (`PspSignatureGuard` + `ConfirmPaymentHandler`); протокол LiqPay описано в [ADR-004](./adr/0004-payment-provider-liqpay.md). `History(...)` — вставка в `order_status_history`; `Paid := {'success', 'sandbox'}`, `Failed := {'failure', 'error'}`.

1. `D := R.form['data']; Sig := R.form['signature']`.
2. Якщо `D = NULL OR Sig = NULL`, то відповідь 400, кінець.
3. `Expected := Base64(SHA1(PrivateKey + D + PrivateKey))`. Якщо `NOT ConstTimeEqual(Expected, Sig)`, то відповідь 401, кінець.
4. `E := ParseJson(Base64Decode(D))`. Якщо `E = NULL OR NOT ValidSchema(E)`, то відповідь 400, кінець.
5. Якщо `E.status ∉ Paid AND E.status ∉ Failed` (проміжний статус), то відповідь 200, кінець.
6. Якщо `E.status ∈ Paid`: `S := LiqPayStatus(E.order_id, timeout := 3 с)`. Якщо `S = NULL`, то відповідь 500 (оплату підтвердить `ReconcilePaymentsJob`), кінець. Якщо `S.status ≠ E.status OR S.payment_id ≠ E.payment_id`, то `Alert('PSP_STATUS_MISMATCH', E.order_id)`, відповідь 401, кінець.
7. `BEGIN; Inserted := INSERT INTO psp_webhook_events(event_id) VALUES (E.payment_id + ':' + E.status) ON CONFLICT DO NOTHING`. Якщо `Inserted = 0`, то `ROLLBACK`, відповідь 200, кінець.
8. `O := SELECT * FROM orders WHERE id = E.order_id FOR UPDATE`. Якщо `O = NULL`, то `ROLLBACK`, відповідь 404, кінець.
9. Якщо `O.status = 'PAID'`, перехід до кроку 13.
10. Якщо `E.status ∈ Failed`: якщо `O.status = 'PENDING'`, то `O.status := 'PAYMENT_FAILED'; O.version := O.version + 1; History(O.id, 'PENDING', 'PAYMENT_FAILED')`; перехід до кроку 13.
11. Якщо `ToMinor(E.amount) ≠ O.amount_minor OR E.currency ≠ O.currency`, то `History(O.id, O.status, O.status, reason := 'AMOUNT_MISMATCH'); Alert('PAYMENT_MISMATCH', O.id)`; перехід до кроку 13.
12. `From := O.status; O.status := 'PAID'; O.paid_at := Now; O.psp_payment_id := E.payment_id; O.version := O.version + 1; History(O.id, From, 'PAID'); OutboxInsert('PaymentConfirmed', aggregate_id := O.id)`.
13. `CommitOk := COMMIT`. Якщо `CommitOk = TRUE`, то відповідь 200; інакше `ROLLBACK`, відповідь 500. Кінець.

Мережевий запит до API LiqPay (крок 6) виконується до відкриття транзакції, щоб не утримувати блокування рядка. Кроки 7–13 повторно використовує `ReconcilePaymentsJob`: раз на хвилину він отримує статус замовлень `PENDING` (старших за 2 хв) і `EXPIRED` (за останні 24 год) через `LiqPayStatus` і передає результат у `ConfirmPaymentHandler`.

```mermaid
graph TD
  S(["Початок: PaymentCallback.Handle(R)"])
  IO1[/"Вхід: D := R.form['data']; Sig := R.form['signature']"/]
  D1{"D = NULL OR Sig = NULL ?"}
  R400[/"Відповідь := 400 Bad Request"/]
  P1["Expected := Base64(SHA1(PrivateKey + D + PrivateKey))"]
  D2{"NOT ConstTimeEqual(Expected, Sig) ?"}
  R401[/"Відповідь := 401 Unauthorized"/]
  P2["E := ParseJson(Base64Decode(D))"]
  D3{"E = NULL OR NOT ValidSchema(E) ?"}
  D4{"E.status ∈ Paid OR E.status ∈ Failed ?"}
  R200[/"Відповідь := 200 OK"/]
  D5{"E.status ∈ Paid ?"}
  IO2[/"S := LiqPayStatus(E.order_id, timeout := 3 с)"/]
  D6{"S = NULL ?"}
  R500[/"Відповідь := 500 Internal Server Error"/]
  D7{"S.status ≠ E.status OR S.payment_id ≠ E.payment_id ?"}
  P3["Alert('PSP_STATUS_MISMATCH', E.order_id)"]
  P4["BEGIN TRANSACTION; Inserted := INSERT INTO psp_webhook_events(event_id) VALUES (E.payment_id + ':' + E.status) ON CONFLICT DO NOTHING"]
  D8{"Inserted = 0 ?"}
  P5["ROLLBACK"]
  P6["O := SELECT * FROM orders WHERE id = E.order_id FOR UPDATE"]
  D9{"O = NULL ?"}
  P6b["ROLLBACK"]
  R404[/"Відповідь := 404 Not Found"/]
  D10{"O.status = 'PAID' ?"}
  D11{"E.status ∈ Failed ?"}
  D12{"O.status = 'PENDING' ?"}
  P7["O.status := 'PAYMENT_FAILED'; O.version := O.version + 1; History(O.id, 'PENDING', 'PAYMENT_FAILED')"]
  D13{"ToMinor(E.amount) ≠ O.amount_minor OR E.currency ≠ O.currency ?"}
  P8["History(O.id, O.status, O.status, reason := 'AMOUNT_MISMATCH'); Alert('PAYMENT_MISMATCH', O.id)"]
  P9["From := O.status; O.status := 'PAID'; O.paid_at := Now; O.psp_payment_id := E.payment_id; O.version := O.version + 1"]
  P10["History(O.id, From, 'PAID'); OutboxInsert('PaymentConfirmed', aggregate_id := O.id)"]
  P11["CommitOk := COMMIT"]
  D14{"CommitOk = TRUE ?"}
  P12["ROLLBACK"]
  E(["Кінець"])

  S --> IO1 --> D1
  D1 -- "Так" --> R400
  D1 -- "Ні" --> P1 --> D2
  D2 -- "Так" --> R401
  D2 -- "Ні" --> P2 --> D3
  D3 -- "Так" --> R400
  D3 -- "Ні" --> D4
  D4 -- "Ні" --> R200
  D4 -- "Так" --> D5
  D5 -- "Ні" --> P4
  D5 -- "Так" --> IO2 --> D6
  D6 -- "Так" --> R500
  D6 -- "Ні" --> D7
  D7 -- "Так" --> P3 --> R401
  D7 -- "Ні" --> P4
  P4 --> D8
  D8 -- "Так" --> P5 --> R200
  D8 -- "Ні" --> P6 --> D9
  D9 -- "Так" --> P6b --> R404
  D9 -- "Ні" --> D10
  D10 -- "Так" --> P11
  D10 -- "Ні" --> D11
  D11 -- "Так" --> D12
  D12 -- "Так" --> P7 --> P11
  D12 -- "Ні" --> P11
  D11 -- "Ні" --> D13
  D13 -- "Так" --> P8 --> P11
  D13 -- "Ні" --> P9 --> P10 --> P11
  P11 --> D14
  D14 -- "Так" --> R200
  D14 -- "Ні" --> P12 --> R500
  R400 --> E
  R401 --> E
  R200 --> E
  R404 --> E
  R500 --> E
```

| Крайовий випадок | Поведінка |
| :--- | :--- |
| Підроблений підпис | 401 до будь-якого звернення до БД. |
| Повторне надсилання старого callback (replay) | Підпис дійсний, але пара `payment_id:status` уже є в `psp_webhook_events` → 200 без змін. |
| Callback зі зміненим статусом за викраденим ключем | Серверна перевірка `action=status` не підтверджує статус → 401 і алерт. |
| API LiqPay недоступний | 500; оплату підтвердить `ReconcilePaymentsJob` після відновлення API. |
| Callback не надійшов (локальне розгортання без тунелю) | `ReconcilePaymentsJob` підтверджує оплату протягом 1 хв. |
| Проміжний статус (`processing`, `wait_*`) | 200 без змін; фінальний статус надійде наступним callback. |
| Оплата після `EXPIRED` | Замовлення переводиться в `PAID`: гроші списано, доступ має бути виданий. |
| Сума не збігається | Статус не змінюється, запис `AMOUNT_MISMATCH` і алерт для ручного розгляду. |
| Невідомий `order_id` | 404 і запис у журнал. |
| Помилка БД | Транзакція відкочується разом із записом `psp_webhook_events`, тому повторна обробка можлива. |
| Паралельні callback одного замовлення | `SELECT … FOR UPDATE` серіалізує обробку. |

---

## 2.4. Безпека застосунку (AppSec)

Модель захисту побудовано за принципом **Defense in Depth**: кожен запит проходить кілька незалежних рубежів (Gateway → Guard → Pipe → домен → БД), і обхід одного з них не дає доступу до даних. Заходи систематизовано за OWASP Top 10:2021 та OWASP ASVS 4.0 (рівень 2).

### 2.4.1. Межі довіри та поверхня атаки

| Межа довіри | Вхідні дані | Основні загрози (STRIDE) | Рубіж захисту |
| :--- | :--- | :--- | :--- |
| Інтернет → API Gateway | HTTPS-запити браузера | Spoofing, DoS, Tampering | TLS 1.3, Rate Limiting, ліміт розміру тіла, заголовки безпеки |
| PSP → API Gateway | Callback LiqPay | Spoofing, Replay | Підпис SHA1 з приватним ключем, серверна перевірка статусу `action=status`, ідемпотентність за `payment_id:status`, allowlist IP |
| Gateway → мікросервіс | Запит з JWT | Elevation of Privilege, Information Disclosure (IDOR) | `JwtAuthGuard`, `RolesGuard`, перевірка власника ресурсу |
| Мікросервіс → БД / Kafka / SeaweedFS | SQL, події, S3 API | Tampering, Information Disclosure | Окремі облікові дані на сервіс, параметризовані запити, приватний bucket |
| Браузер → SeaweedFS | Presigned URL | Information Disclosure | Підпис S3 V4, строк дії 15 хв, лише `GET` одного об'єкта |

### 2.4.2. Автентифікація та керування сесіями

| Механізм | Параметри | Вимога |
| :--- | :--- | :--- |
| Хешування паролів | Argon2id (`argon2`, libsodium): `memoryCost = 19 456 KiB` (19 МіБ), `timeCost = 2`, `parallelism = 1`, сіль 16 байт, хеш 32 байти — мінімальна конфігурація OWASP Password Storage Cheat Sheet | [SRS-NFR-SEC-03](./srs.md#srs-nfr-sec-03) |
| Політика пароля | 12–128 символів, перевірка за словником поширених паролів zxcvbn-ts (≈ 49 000 записів; серед топ-10 000 лише 25 паролів мають довжину ≥ 12); без вимог до складу (NIST SP 800-63B) | [SRS-FUN-01](./srs.md#srs-fun-01) |
| Access token | JWT RS256, ключ RSA 2048 біт, TTL 15 хв; claims `sub`, `role`, `iat`, `exp`, `jti`, `kid`. Перевіряється лише `alg = RS256`, токени з `alg: none` або HS256 відхиляються | [SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02) |
| Публікація ключів | JWKS `/.well-known/jwks.json`; ротація ключа кожні 90 діб, старий ключ публікується ще 15 хв (TTL access token) | [SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02) |
| Refresh token | Випадкові 256 біт, у БД — лише SHA-256 хеш; TTL 7 діб; cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`. Ротація при кожному використанні; повторне використання старого токена анулює всю «сім'ю» токенів користувача | [SRS-FUN-03](./srs.md#srs-fun-03) |
| Захист від перебору | 5 запитів/хв на IP для `/auth/login` і `/auth/register` (Nginx); після 10 невдалих входів за 15 хв обліковий запис блокується на 15 хв; відповідь 401 однакова для невірного e-mail і пароля | [SRS-NFR-SEC-04](./srs.md#srs-nfr-sec-04) |

Access token зберігається лише в пам'яті SPA (не в `localStorage`), тому XSS не може викрасти його з диска; refresh token недоступний JavaScript через `HttpOnly`. `SameSite=Strict` і обмеження `Path` унеможливлюють CSRF на `/auth/refresh`.

### 2.4.3. Авторизація: RBAC та захист від IDOR

**RBAC.** Ролі `STUDENT`, `AUTHOR`, `ADMIN` зберігаються в claim `role`. Декоратор `@Roles(...)` з `RolesGuard` застосовано на рівні контролера, а глобальний guard за замовчуванням вимагає автентифікації (deny by default). Публічні маршрути явно позначено `@Public()` — це лише `GET /catalog/*` і `/auth/*`.

**IDOR (Insecure Direct Object Reference).** Ідентифікатори ресурсів — UUIDv7, але непередбачуваність ID не вважається захистом. Кожен запит до ресурсу користувача фільтрується за власником на рівні запиту до БД:

| Маршрут | Перевірка власника | Відповідь при чужому ресурсі |
| :--- | :--- | :--- |
| `GET /orders/{orderId}` | `WHERE id = :orderId AND user_id = :sub` | 404 (не 403), щоб не розкривати факт існування замовлення |
| `GET /access/courses` | `WHERE user_id = :sub` — параметра `userId` в API немає | — |
| `POST /access/courses/{courseId}/assets/{assetId}/download-url` | Активний `access_grants (user_id = :sub, course_id = :courseId)` і `asset_snapshot.course_id = :courseId` | 403, якщо доступу немає; 404, якщо файл не належить курсу |
| Зміна курсу (Course Service) | `courses.author_id = :sub` або роль `ADMIN` | 403 |

### 2.4.4. Валідація вводу та захист від Mass Assignment

- Глобальний `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`: поля, яких немає в DTO, призводять до 400 ([SRS-NFR-SEC-06](./srs.md#srs-nfr-sec-06)). Контракт це дублює: `additionalProperties: false` у схемах запитів [openapi.yaml](./api/openapi.yaml).
- **Mass Assignment.** DTO містять лише поля, які клієнт має право задавати. `CreateOrderRequest` має одне поле `courseId`; `userId` береться з JWT, ціна — зі знімка курсу, статус — з агрегата. Запит `{"courseId": "…", "price": {"amountMinor": 1}, "status": "PAID"}` відхиляється з 400. DTO ніколи не передаються в `repository.save()` напряму — лише через методи агрегата.
- **Injection (A03).** Доступ до PostgreSQL — лише через параметризовані запити TypeORM; конкатенація SQL заборонена правилом ESLint і перевіряється Semgrep у CI. Ключі Redis формуються лише з валідованих значень (`^[a-z0-9-]{1,50}$`).
- **Ліміти розміру.** Обмеження довжини рядків і масивів задано в DTO та OpenAPI (`maxLength`, `maxItems`); розмір тіла запиту обмежує Gateway (див. [2.5.5](#255-потоки-даних-та-політики-периметра-data-flows)).

### 2.4.5. Захист периметра та конфігурація

- TLS 1.3 на Nginx, HSTS `max-age=31536000; includeSubDomains` ([SRS-NFR-SEC-01](./srs.md#srs-nfr-sec-01)).
- Заголовки безпеки (`helmet` + Nginx): `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`; заголовок `Server` і `X-Powered-By` вимкнено.
- CORS: SPA і API обслуговуються з одного origin, тому крос-доменні запити заборонені; дозволений лише явний перелік origin з конфігурації, без `*` і без `credentials` для сторонніх доменів.
- `GlobalExceptionFilter` не повертає stack trace, SQL-повідомлення і назви внутрішніх сервісів.
- Контейнери запускаються від непривілейованого користувача (`USER node`), з `read_only: true` файловою системою та `cap_drop: [ALL]`; порти БД, Kafka, Redis, SeaweedFS не публікуються назовні Docker-мережі.
- SSRF (A10): сервіси не виконують запитів за URL, отриманими від клієнта; адреса PSP задана в конфігурації, presigned URL генерується сервером.

### 2.4.6. Керування секретами

| Секрет | Зберігання | Ротація |
| :--- | :--- | :--- |
| Приватний ключ JWT (RSA 2048) | Docker secret `/run/secrets/jwt_private_key`, доступний лише Identity Service | 90 діб, через `kid` |
| Приватний ключ LiqPay (підпис checkout і callback) | Docker secret Order Service | При компрометації, через кабінет LiqPay |
| Паролі БД (окремий користувач на сервіс, лише права на власну схему) | Docker secrets | При компрометації |
| Ключі доступу SeaweedFS (S3) | Docker secrets; Course — права запису, Access — лише читання та підпис URL | 90 діб |

Секрети не зберігаються в Git: `.env` додано до `.gitignore`, у репозиторії — лише `.env.example`. GitHub Secret Scanning і `gitleaks` у CI блокують коміт із ключем.

### 2.4.7. Аудит-логування

Події безпеки записуються окремим логером із полем `"audit": true` у JSON-форматі разом із `correlationId`, `userId` (UUID), IP-адресою та результатом:

- вхід (успіх / невдача), блокування облікового запису, ротація та анулювання refresh token;
- зміна ролі користувача, видалення (анонімізація) облікового запису;
- переходи статусу замовлення, розбіжність суми оплати (`AMOUNT_MISMATCH`), відхилені вебхуки з невірним підписом;
- видача presigned URL, повторна публікація подій з DLQ адміністратором.

Персональні дані (e-mail, ім'я) у логи не потрапляють ([SRS-NFR-SEC-09](./srs.md#srs-nfr-sec-09)): Pino `redact` маскує поля `email`, `password`, `authorization`, `cookie`. Дані платіжних карток система не отримує взагалі ([SRS-NFR-SEC-07](./srs.md#srs-nfr-sec-07)). Строк зберігання аудит-логів — 90 діб.

### 2.4.8. Безпека ланцюга постачання

- `npm ci` з `package-lock.json`, заборона скриптів встановлення сторонніх пакетів за замовчуванням (`ignore-scripts`).
- Dependabot: щотижнева перевірка npm-залежностей, Docker-образів і GitHub Actions.
- Trivy у GitHub Actions сканує залежності та образи; збірка зупиняється при знахідках рівня `CRITICAL` або `HIGH` ([SRS-NFR-SEC-08](./srs.md#srs-nfr-sec-08)).
- SonarQube Quality Gate і ESLint (`eslint-plugin-security`) — 0 blocker/critical ([SRS-NFR-MAINT-02](./srs.md#srs-nfr-maint-02)); базові образи — `node:22-alpine` з фіксованим digest.

### 2.4.9. Відповідність OWASP Top 10:2021

| Категорія OWASP | Заходи в проєкті | Розділ |
| :--- | :--- | :--- |
| A01 Broken Access Control | Deny by default, RBAC Guards, фільтр за власником (IDOR), presigned URL 15 хв | [2.4.3](#243-авторизація-rbac-та-захист-від-idor) |
| A02 Cryptographic Failures | TLS 1.3, Argon2id, JWT RS256, хеш refresh token | [2.4.2](#242-автентифікація-та-керування-сесіями) |
| A03 Injection | Параметризовані запити, `ValidationPipe`, regex-обмеження параметрів | [2.4.4](#244-валідація-вводу-та-захист-від-mass-assignment) |
| A04 Insecure Design | Модель загроз, ідемпотентність, Rate Limiting, перевірка суми оплати | [2.4.1](#241-межі-довіри-та-поверхня-атаки) |
| A05 Security Misconfiguration | Заголовки безпеки, закритий CORS, non-root контейнери, без stack trace | [2.4.5](#245-захист-периметра-та-конфігурація) |
| A06 Vulnerable and Outdated Components | Dependabot, Trivy, фіксовані версії образів | [2.4.8](#248-безпека-ланцюга-постачання) |
| A07 Identification and Authentication Failures | Ліміт входів, блокування облікового запису, ротація refresh token | [2.4.2](#242-автентифікація-та-керування-сесіями) |
| A08 Software and Data Integrity Failures | Підпис callback і серверна перевірка статусу платежу, `npm ci` з lock-файлом | [2.4.1](#241-межі-довіри-та-поверхня-атаки), [2.4.8](#248-безпека-ланцюга-постачання) |
| A09 Security Logging and Monitoring Failures | Аудит-лог, `correlationId`, алерти Prometheus | [2.4.7](#247-аудит-логування) |
| A10 Server-Side Request Forgery | Немає запитів за URL від клієнта | [2.4.5](#245-захист-периметра-та-конфігурація) |

---

## 2.5. Специфікація міжсервісних контрактів (API)

Контракти розроблено за підходом **API-First**. Деталізовану специфікацію ендпоінтів у форматі OpenAPI 3.0 зафіксовано у файлі [openapi.yaml](./api/openapi.yaml). Специфікація придатна для генерації серверних стабів NestJS і клієнтського SDK для React (`openapi-generator`).

### 2.5.1. Синхронні REST-інтерфейси (Web SPA / PSP → API Gateway → мікросервіс)

| Метод і шлях | Від → До | Авторизація | Успіх | Помилки | Вимоги |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /auth/register` | Web SPA → Identity Service | — | 201 | 400, 409, 413, 429, 500 | [SRS-FUN-01](./srs.md#srs-fun-01) |
| `POST /auth/login` | Web SPA → Identity Service | — | 200 | 400, 401, 413, 429, 500 | [SRS-FUN-02](./srs.md#srs-fun-02) |
| `POST /auth/refresh` | Web SPA → Identity Service | cookie `refresh_token` | 200 | 401, 429, 500 | [SRS-FUN-03](./srs.md#srs-fun-03) |
| `GET /catalog/courses` | Web SPA → Catalog Query Service | — | 200 | 400, 429, 500 | [SRS-FUN-11](./srs.md#srs-fun-11) |
| `GET /catalog/courses/{courseId}` | Web SPA → Catalog Query Service | — | 200 | 400, 404, 429, 500 | [SRS-FUN-12](./srs.md#srs-fun-12) |
| `POST /orders` | Web SPA → Order Service | JWT, роль `STUDENT`; заголовок `Idempotency-Key` | 201 / 200 (повтор) | 400, 401, 403, 404, 409, 413, 429, 500, 502 | [SRS-FUN-13…16](./srs.md#srs-fun-13) |
| `GET /orders/{orderId}` | Web SPA → Order Service | JWT, власник замовлення | 200 | 400, 401, 403, 404, 429, 500 | [SRS-FUN-13](./srs.md#srs-fun-13) |
| `POST /webhooks/psp` | PSP (LiqPay) → Order Service | Підпис `signature` у тілі форми | 200 | 400, 401, 403, 404, 413, 429, 500 | [SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27) |
| `GET /access/courses` | Web SPA → Access Service | JWT | 200 | 400, 401, 429, 500 | [SRS-FUN-24](./srs.md#srs-fun-24) |
| `POST /access/courses/{courseId}/assets/{assetId}/download-url` | Web SPA → Access Service | JWT, активний Access Grant | 201 | 400, 401, 403, 404, 429, 500 | [SRS-FUN-23](./srs.md#srs-fun-23) |

### 2.5.2. Проєктні рішення контракту

- Формат помилок — RFC 9457 `application/problem+json` з полями `correlationId` та `errors[]` для валідації полів.
- Гроші — об'єкт `Money { amountMinor: int32, currency: ISO 4217 }`; узгоджено з `*_minor` у БД.
- `POST /orders` ідемпотентний за `Idempotency-Key`: повторний запит повертає 200 із наявним замовленням.
- Пагінація — курсорна (`cursor`, `limit` ≤ 50), без `OFFSET`, що узгоджено з ZSET-індексами Redis.
- `securitySchemes`: `bearerAuth` (JWT RS256), `refreshCookie` (cookie `refresh_token`) і `pspSignature` (підпис callback LiqPay у полі `signature`). Ендпоінти каталогу, реєстрації та входу публічні (`security: []`).
- Для замовлення іншого користувача `GET /orders/{orderId}` повертає 404, а не 403, щоб не розкривати факт його існування; 403 означає лише недостатню роль.

### 2.5.3. Асинхронні контракти (доменні події Kafka)

| Подія | Топік, ключ | Продюсер → Консюмери | Поля `payload` |
| :--- | :--- | :--- | :--- |
| `CourseUpserted` | `course.events`, `courseId` | Course → Catalog Query, Order, Access | `courseId`, `version`, `title`, `authorId`, `category`, `tags[]`, `priceMinor`, `currency`, `status`, `publishedAt`, `assets[] {assetId, objectKey, contentType}` |
| `AccessGranted` | `access.events`, `userId` | Access → (адмін-панель, сповіщення) | `grantId`, `userId`, `courseId`, `orderId`, `grantedAt` |
| `OrderCreated` | `order.events`, `orderId` | Order → (аналітика, резерв) | `orderId`, `userId`, `courseId`, `amountMinor`, `currency`, `createdAt` |
| `PaymentConfirmed` | `order.events`, `orderId` | Order → Access | `orderId`, `userId`, `courseId`, `amountMinor`, `currency`, `paidAt` |

Усі події мають конверт `{ eventId: uuid, eventType, occurredAt, correlationId, payload }`; `eventId` збігається з `outbox.id`.

### 2.5.4. Карта інтерфейсних маршрутів (топологія API)

Кожен зовнішній маршрут має ідентифікатор `API-REQ-xx`. Таблиця збігається з [openapi.yaml](./api/openapi.yaml) за методом, шляхом, тілом запиту та схемою відповіді (перевіряється скриптом, див. [2.8.3](#283-production-readiness-report)). Базовий шлях — `https://<host>/api/v1`.

| ID | Метод | URI | Контейнер (upstream) | Payload запиту | Успішна відповідь | Авторизація | Вимоги |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| API-REQ-01 | `POST` | `/auth/register` | Identity Service | `RegisterRequest {email, password, displayName}` | 201 `UserProfile` | — | [SRS-FUN-01](./srs.md#srs-fun-01) |
| API-REQ-02 | `POST` | `/auth/login` | Identity Service | `LoginRequest {email, password}` | 200 `TokenResponse` + `Set-Cookie: refresh_token` | — | [SRS-FUN-02](./srs.md#srs-fun-02) |
| API-REQ-03 | `POST` | `/auth/refresh` | Identity Service | — (cookie `refresh_token`) | 200 `TokenResponse` + `Set-Cookie: refresh_token` | refresh cookie | [SRS-FUN-03](./srs.md#srs-fun-03) |
| API-REQ-04 | `GET` | `/catalog/courses` | Catalog Query Service | query: `category`, `tag`, `authorId`, `priceMin`, `priceMax`, `cursor`, `limit` | 200 `CoursePage` | — | [SRS-FUN-11](./srs.md#srs-fun-11) |
| API-REQ-05 | `GET` | `/catalog/courses/{courseId}` | Catalog Query Service | path: `courseId` | 200 `CourseDetails` | — | [SRS-FUN-12](./srs.md#srs-fun-12) |
| API-REQ-06 | `POST` | `/orders` | Order Service | header `Idempotency-Key`; `CreateOrderRequest {courseId}` | 201 / 200 `CreateOrderResponse` | JWT, роль `STUDENT` | [SRS-FUN-13…16](./srs.md#srs-fun-13) |
| API-REQ-07 | `GET` | `/orders/{orderId}` | Order Service | path: `orderId` | 200 `Order` | JWT, власник | [SRS-FUN-13](./srs.md#srs-fun-13) |
| API-REQ-08 | `POST` | `/webhooks/psp` | Order Service | форма `LiqPayCallback {data, signature}` | 200 | Підпис SHA1 + `action=status` | [SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27) |
| API-REQ-09 | `GET` | `/access/courses` | Access Service | query: `cursor`, `limit` | 200 `AccessGrantPage` | JWT | [SRS-FUN-24](./srs.md#srs-fun-24) |
| API-REQ-10 | `POST` | `/access/courses/{courseId}/assets/{assetId}/download-url` | Access Service | path: `courseId`, `assetId` | 201 `DownloadUrl` | JWT + активний Access Grant | [SRS-FUN-23](./srs.md#srs-fun-23) |

**Маршрутизація на API Gateway (Nginx `location`).** Gateway зіставляє префікс шляху з upstream-контейнером і не змінює тіло запиту:

| `location` | Upstream | Маршрути |
| :--- | :--- | :--- |
| `/api/v1/auth/` | `identity-service:3000` | API-REQ-01…03 |
| `/api/v1/catalog/` | `catalog-query-service:3000` | API-REQ-04, 05 |
| `/api/v1/orders` | `order-service:3000` | API-REQ-06, 07 |
| `= /api/v1/webhooks/psp` | `order-service:3000` | API-REQ-08 |
| `/api/v1/access/` | `access-service:3000` | API-REQ-09, 10 |
| інші шляхи `/api/` | — | 404 `application/problem+json` |

Маршрути автора й адміністратора (Course Service, адмін-панель Outbox/DLQ, [SRS-FUN-06…09](./srs.md#srs-fun-06), [SRS-FUN-25](./srs.md#srs-fun-25), [SRS-FUN-26](./srs.md#srs-fun-26)) не входять до публічного контракту v1 і специфікуються окремим файлом `openapi-admin.yaml` на етапі реалізації.

### 2.5.5. Потоки даних та політики периметра (Data Flows)

| ID | Max Body Size | Rate Limiting | CORS | Пагінація | Контроль доступу до об'єкта (IDOR) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| API-REQ-01 | 4 KB | `auth`: 5 req/хв на IP | same-origin | — | — |
| API-REQ-02 | 4 KB | `auth`: 5 req/хв на IP | same-origin | — | — |
| API-REQ-03 | 1 KB | `api`: 20 req/s на IP | same-origin; cookie `SameSite=Strict` | — | Refresh token прив'язаний до користувача; повторне використання анулює сім'ю токенів |
| API-REQ-04 | 1 KB | `api`: 20 req/s на IP | same-origin | курсорна, `limit` 1…50 (типово 20), `cursor` ≤ 200 символів | Публічні дані |
| API-REQ-05 | 1 KB | `api`: 20 req/s на IP | same-origin | — | Публічні дані; лише курси зі статусом `PUBLISHED` |
| API-REQ-06 | 1 KB | `api`: 20 req/s на IP | same-origin | — | `userId` береться з JWT, а не з тіла |
| API-REQ-07 | 1 KB | `api`: 20 req/s на IP | same-origin | — | `WHERE id = :orderId AND user_id = :sub`; чуже замовлення → 404 |
| API-REQ-08 | 64 KB | `psp`: allowlist IP-адрес PSP, 50 req/s | не застосовується (server-to-server) | — | Замовлення шукається за `order_id` з підписаних даних і підтверджується запитом статусу |
| API-REQ-09 | 1 KB | `api`: 20 req/s на IP | same-origin | курсорна, `limit` 1…50 (типово 20) | `WHERE user_id = :sub` |
| API-REQ-10 | 1 KB | `api`: 20 req/s на IP | same-origin | — | Активний Access Grant `(sub, courseId)` і належність `assetId` курсу; інакше 403 / 404 |

**Загальні правила.**

- **Max Body Size.** Ліміт задає Nginx (`client_max_body_size` у кожному `location`); перевищення — HTTP 413 у форматі `application/problem+json` ще до передачі запиту в мікросервіс. Додатково `ValidationPipe` обмежує довжину полів (`maxLength`, `maxItems`). Завантаження файлів курсу (Course Service, `multipart/form-data`) має окремий ліміт 500 МБ і не входить до публічного контракту v1.
- **Rate Limiting.** Nginx `limit_req` з алгоритмом «leaky bucket»: зона `api` — 20 req/s, `burst=40 nodelay`; зона `auth` — 5 req/хв, `burst=3`; зона `psp` — 50 req/s лише для IP-адрес PSP ([SRS-NFR-SEC-04](./srs.md#srs-nfr-sec-04)). Перевищення — HTTP 429 із заголовком `Retry-After`; успішні відповіді каталогу містять `RateLimit-Remaining`.
- **CORS.** SPA і API мають один origin, тому крос-доменні запити не потрібні: Nginx не додає `Access-Control-Allow-Origin`, preflight-запити `OPTIONS` з чужого origin отримують 403. Для середовища розробки (`http://localhost:5173`) origin задається змінною `CORS_ALLOWED_ORIGINS`, без `*`.
- **Пагінація.** Лише курсорна: `cursor` — непрозорий рядок base64url з парою `(ключ сортування, id)`, що відповідає позиції в ZSET Redis або індексу B-tree PostgreSQL. `OFFSET` не використовується, тому час відповіді не зростає з номером сторінки. `limit > 50` → 400.
- **Таймаути.** `proxy_read_timeout`: 5 с для каталогу та доступу, 15 с для `/orders` (виклик PSP: 3 с × 3 спроби). Перевищення — 504.

**Наскрізний потік даних сценарію купівлі** (сценарій UC-01, [2.6.3](#263-специфікація-uc-01-купити-курс)):

```mermaid
sequenceDiagram
  autonumber
  actor S as Студент (Web SPA)
  participant GW as API Gateway (Nginx)
  participant OS as Order Service
  participant DB as order_db
  participant PSP as LiqPay
  participant K as Kafka
  participant AS as Access Service

  S->>GW: POST /api/v1/orders {courseId}, Idempotency-Key (≤ 1 KB)
  GW->>OS: перевірка limit_req, client_max_body_size, X-Correlation-Id
  OS->>DB: BEGIN, INSERT orders (PENDING), INSERT outbox (OrderCreated), COMMIT
  OS->>OS: data, signature, checkoutUrl (локально)
  OS-->>S: 201 {orderId, status: PENDING, checkoutUrl}
  S->>PSP: введення платіжних даних (redirect)
  PSP->>GW: POST /api/v1/webhooks/psp (data, signature, ≤ 64 KB)
  GW->>OS: allowlist IP PSP
  OS->>PSP: action=status (timeout 3 с)
  PSP-->>OS: status: success
  OS->>DB: PENDING → PAID, INSERT outbox (PaymentConfirmed)
  OS-->>PSP: 200
  OS->>K: OutboxRelay: PaymentConfirmed (order.events)
  K->>AS: PaymentConfirmed
  AS->>AS: processed_events + INSERT access_grants
  S->>GW: GET /api/v1/orders/{orderId} (опитування)
  GW->>OS: перевірка власника
  OS-->>S: 200 {status: PAID}
```

---

## 2.6. Моделювання сценаріїв використання (Use Cases)

### 2.6.1. Діаграма прецедентів

Діаграму виконано в StarUML (UML 2.5). Вихідний файл моделі — [use-case-diagram.mdj](./diagrams/use-case-diagram.mdj).

![Діаграма прецедентів платформи](./diagrams/use-case-diagram.png)

**Нотація.** Первинні актори (ініціюють сценарій) розміщено ліворуч, вторинні (зовнішні системи та таймер) — праворуч. Прямокутник — межа системи. `«include»` — обов'язкова частина базового сценарію; `«extend»` — необов'язкове розширення в точці розширення; трикутна стрілка між акторами — узагальнення: Студент успадковує прецеденти Гостя, Автор — прецеденти Студента.

### 2.6.2. Каталог прецедентів

| ID | Прецедент | Актори | Зв'язки | Вимоги |
| :--- | :--- | :--- | :--- | :--- |
| UC-01 | Купити курс | Студент; PSP (через UC-14) | `«include»` UC-14 | [SRS-FUN-13…17](./srs.md#srs-fun-13), [SRS-FUN-27](./srs.md#srs-fun-27) |
| UC-02 | Отримати матеріал курсу | Студент | `«include»` UC-15 | [SRS-FUN-23](./srs.md#srs-fun-23) |
| UC-03 | Переглянути каталог курсів | Гість | — | [SRS-FUN-11](./srs.md#srs-fun-11) |
| UC-04 | Переглянути картку курсу | Гість | `«extend»` UC-03 | [SRS-FUN-12](./srs.md#srs-fun-12) |
| UC-05 | Зареєструватися | Гість | — | [SRS-FUN-01](./srs.md#srs-fun-01) |
| UC-06 | Увійти в систему | Гість | — | [SRS-FUN-02](./srs.md#srs-fun-02), [SRS-FUN-03](./srs.md#srs-fun-03) |
| UC-07 | Переглянути мої курси | Студент | — | [SRS-FUN-24](./srs.md#srs-fun-24) |
| UC-08 | Створити або оновити курс | Автор | — | [SRS-FUN-07](./srs.md#srs-fun-07), [SRS-FUN-09](./srs.md#srs-fun-09) |
| UC-09 | Завантажити матеріали курсу | Автор | `«extend»` UC-08 | [SRS-FUN-08](./srs.md#srs-fun-08) |
| UC-10 | Змінити роль користувача | Адміністратор | — | [SRS-FUN-06](./srs.md#srs-fun-06) |
| UC-11 | Переглянути стан Outbox і DLQ | Адміністратор | — | [SRS-FUN-25](./srs.md#srs-fun-25) |
| UC-12 | Повторно опублікувати подію з DLQ | Адміністратор | `«extend»` UC-11 | [SRS-FUN-26](./srs.md#srs-fun-26) |
| UC-13 | Анулювати прострочене замовлення | Планувальник (таймер) | — | [SRS-FUN-18](./srs.md#srs-fun-18) |
| UC-14 | Оплатити через PSP | PSP | включається в UC-01 | [SRS-FUN-16](./srs.md#srs-fun-16), [SRS-FUN-17](./srs.md#srs-fun-17) |
| UC-15 | Перевірити право доступу | — | включається в UC-02 | [SRS-FUN-23](./srs.md#srs-fun-23) |

Анонімізація облікового запису ([SRS-FUN-05](./srs.md#srs-fun-05)) і проєкція каталогу ([SRS-FUN-10](./srs.md#srs-fun-10)) не мають окремих прецедентів: перша є службовою операцією Identity Service, друга — внутрішньою реакцією системи на UC-08.

### 2.6.3. Специфікація UC-01 «Купити курс»

| Поле | Значення |
| :--- | :--- |
| Первинний актор | Студент |
| Вторинні актори | PSP (Hosted Checkout, вебхуки) |
| Мета | Отримати постійний доступ до платного курсу |
| Рівень | Цільовий сценарій користувача (user goal) |
| Задіяні контейнери | Web SPA, API Gateway, Order Service, `order_db`, PSP, Kafka, Access Service, `access_db` |
| Маршрути API | [API-REQ-06](#254-карта-інтерфейсних-маршрутів-топологія-api), API-REQ-07, API-REQ-08 |

**Передумови (Preconditions).**

- PRE-1. Студент автентифікований: має дійсний access token з роллю `STUDENT` (UC-06).
- PRE-2. Курс має статус `PUBLISHED`, і його знімок ціни є в `order_db.course_snapshot`.
- PRE-3. Студент не має активного Access Grant на курс і замовлення `PENDING` на цей курс.
- PRE-4. Налаштовано sandbox-ключі LiqPay (або `PAYMENT_PROVIDER=emulator`); `server_url` доступний ззовні через тунель, інакше оплату підтверджує `ReconcilePaymentsJob` ([ADR-004](./adr/0004-payment-provider-liqpay.md)).

**Основний успішний сценарій (Happy Path).**

| № | Дія актора | Реакція системи |
| :--- | :--- | :--- |
| 1 | Студент на картці курсу натискає «Купити». | Web SPA генерує `Idempotency-Key` (UUID), зберігає його в `sessionStorage` для цього курсу та надсилає `POST /api/v1/orders {courseId}`. |
| 2 | — | API Gateway перевіряє ліміт 20 req/s, розмір тіла ≤ 1 KB і додає `X-Correlation-Id`. `JwtAuthGuard` перевіряє підпис RS256, `RolesGuard` — роль `STUDENT`. |
| 3 | — | `ValidationPipe` перевіряє DTO. `CreateOrderHandler` читає ціну з `course_snapshot` і перевіряє, що в студента немає доступу та активного замовлення. |
| 4 | — | В одній транзакції: `INSERT orders` (статус `PENDING`, ціна, `expires_at = now + 30 хв`, `client_request_id`), `INSERT order_status_history`, `INSERT outbox (OrderCreated)`; `COMMIT`. |
| 5 | — | `PspPaymentAdapter` локально формує `data`, `signature` і посилання на сторінку оплати LiqPay (`order_id` = ідентифікатор замовлення) та повертає **201** `{id, status: PENDING, price, expiresAt, checkoutUrl}` із заголовком `Location`. |
| 6 | Студента переадресовано на `checkoutUrl`; він вводить платіжні дані на сторінці PSP. | Дані картки не проходять через систему ([SRS-NFR-SEC-07](./srs.md#srs-nfr-sec-07)). |
| 7 | LiqPay надсилає callback (`data`, `signature`) зі статусом `success` (`sandbox` у тестовому режимі). | `PspSignatureGuard` перевіряє підпис. `ConfirmPaymentHandler` (алгоритм [А3](#2333-алгоритм-а3-обробка-callback-liqpay)) підтверджує статус запитом `action=status`, переводить замовлення `PENDING → PAID`, пише історію та `PaymentConfirmed` в Outbox; відповідь **200**. |
| 8 | — | `OutboxRelay` публікує `PaymentConfirmed` у `order.events`. Access Service ідемпотентно створює Access Grant (алгоритм [А2](#2332-алгоритм-а2-idempotent-consumer-з-retry-та-dlq)). |
| 9 | PSP повертає студента на сторінку SPA. | SPA кожні 2 с опитує `GET /api/v1/orders/{orderId}`; після відповіді **200** `{status: PAID}` показує курс у розділі «Мої курси» та видаляє `Idempotency-Key`. |

**Постумови (Postconditions).**

- POST-1. `orders.status = PAID`, заповнено `paid_at`, `psp_payment_id`; в `order_status_history` є переходи `→ PENDING` і `PENDING → PAID`.
- POST-2. Події `OrderCreated` і `PaymentConfirmed` позначені `published_at` в Outbox.
- POST-3. В `access_db.access_grants` є запис `ACTIVE` для пари (студент, курс); курс повертається маршрутом API-REQ-09 не пізніше ніж через 2 с після вебхука ([SRS-NFR-PERF-04](./srs.md#srs-nfr-perf-04)).
- Мінімальні гарантії (за будь-якого результату): немає списання коштів без замовлення в системі; немає двох замовлень на один `Idempotency-Key`; номер картки ніде не зберігається.

**Альтернативні потоки (Alternative Flows).**

| ID | Умова | Старт | Кроки | Повернення |
| :--- | :--- | :--- | :--- | :--- |
| AF-01 | Повторний запит із тим самим `Idempotency-Key` (подвійне натискання, обрив мережі) | Крок 3 | 3a. Обробник знаходить замовлення за `UNIQUE (user_id, client_request_id)`. 3b. Нове замовлення не створюється; відповідь **200** з наявним замовленням і тим самим `checkoutUrl`. | Крок 6 |
| AF-02 | Студент скасував оплату на сторінці PSP | Крок 6 | 6a. PSP повертає студента на `cancelUrl`; замовлення залишається `PENDING`. 6b. SPA показує «Оплату не завершено» і кнопку «Спробувати ще раз», яка надсилає запит з тим самим `Idempotency-Key` (AF-01). | Крок 6 |
| AF-03 | Оплата надійшла після закінчення 30 хв (замовлення вже `EXPIRED` через UC-13) | Крок 7 | 7a. `ConfirmPaymentHandler` дозволяє перехід `EXPIRED → PAID` ([SRS-FUN-17](./srs.md#srs-fun-17)), бо кошти вже списано. 7b. Записується `PaymentConfirmed`. | Крок 8 |

**Потоки винятків (Exception Flows).**

| ID | Умова | Старт | Реакція системи | Відкат / компенсація |
| :--- | :--- | :--- | :--- | :--- |
| EF-01 | Access token прострочено | Крок 2 | **401**. SPA викликає `POST /auth/refresh` і повторює запит з тим самим ключем; якщо refresh недійсний — переадресація на вхід (UC-06). | Стан не змінювався. |
| EF-02 | Курс уже куплено або є інше замовлення `PENDING` | Крок 3 | **409** `application/problem+json`; SPA пропонує перейти до «Мої курси». | Транзакція не відкривалась. |
| EF-03 | Курс не знайдено або не опубліковано | Крок 3 | **404**. | Транзакція не відкривалась. |
| EF-04 | Помилка БД під час транзакції | Крок 4 | **500** без деталей; помилка з `correlationId` у лозі. | `ROLLBACK`: замовлення та подія Outbox не зберігаються, PSP не викликається. Повтор з тим самим ключем безпечний. |
| EF-05 | API LiqPay недоступний під час перевірки статусу | Крок 7 | **500**; замовлення залишається `PENDING`, SPA продовжує опитування. | Компенсація: `ReconcilePaymentsJob` підтверджує оплату після відновлення API, зокрема для замовлень, що вже перейшли в `EXPIRED`. |
| EF-06 | LiqPay відхилив платіж (статус `failure` або `error`) | Крок 7 | `PENDING → PAYMENT_FAILED` ([SRS-FUN-27](./srs.md#srs-fun-27)); **200**. SPA показує «Оплату відхилено» і дозволяє нове замовлення з новим ключем. | Доступ не видається; подія `PaymentConfirmed` не створюється. |
| EF-07 | Невірний підпис або статус не підтверджено запитом `action=status` | Крок 7 | **401**; запис в аудит-лог і алерт. | Стан замовлення не змінюється. |
| EF-08 | Сума або валюта у вебхуку не збігається із замовленням | Крок 7 | Статус не змінюється; запис `AMOUNT_MISMATCH` в історії, алерт адміністратору; **200**. | Ручне повернення коштів через PSP. |
| EF-09 | Kafka недоступна | Крок 8 | Замовлення `PAID`, подія чекає в Outbox; SPA показує «Оплату отримано, доступ буде надано найближчим часом». | Компенсація не потрібна: `OutboxRelay` опублікує подію після відновлення брокера ([SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01)). |

### 2.6.4. Специфікація UC-02 «Отримати матеріал курсу»

| Поле | Значення |
| :--- | :--- |
| Первинний актор | Студент |
| Мета | Відкрити або завантажити файл уроку придбаного курсу |
| Задіяні контейнери | Web SPA, API Gateway, Catalog Query Service, Access Service, `access_db`, SeaweedFS |
| Маршрути API | API-REQ-09, API-REQ-05, API-REQ-10 |

**Передумови.**

- PRE-1. Студент автентифікований (UC-06).
- PRE-2. В `access_db.access_grants` є запис `ACTIVE` для пари (студент, курс) — результат UC-01.
- PRE-3. `asset_snapshot` містить файл уроку з `object_key` (отримано з події `CourseUpserted`).

**Основний успішний сценарій.**

| № | Дія актора | Реакція системи |
| :--- | :--- | :--- |
| 1 | Студент відкриває розділ «Мої курси». | `GET /api/v1/access/courses?limit=20`: Access Service повертає **200** `AccessGrantPage`, вибраний за `user_id = sub`. |
| 2 | Студент обирає курс. | SPA отримує структуру уроків через `GET /api/v1/catalog/courses/{courseId}` (**200** `CourseDetails`). |
| 3 | Студент натискає «Відкрити матеріал» уроку. | SPA надсилає `POST /api/v1/access/courses/{courseId}/assets/{assetId}/download-url`. |
| 4 | — | Gateway перевіряє ліміт; `JwtAuthGuard` — токен; `ValidationPipe` — формат UUID обох параметрів. |
| 5 | — | `«include»` UC-15: Access Service перевіряє активний Access Grant `(sub, courseId)` і належність `assetId` курсу в `asset_snapshot`. |
| 6 | — | Генерує presigned URL `GET` (підпис S3 V4, строк 900 с) для `object_key`, пише подію в аудит-лог і повертає **201** `{url, expiresAt}`. |
| 7 | Браузер відкриває файл за посиланням. | SeaweedFS перевіряє підпис і строк дії та віддає файл напряму, без навантаження на мікросервіси. |

**Постумови.**

- POST-1. Студент отримав файл; посилання дійсне 15 хв ([SRS-FUN-23](./srs.md#srs-fun-23)).
- POST-2. В аудит-лозі є запис про видачу посилання (`userId`, `courseId`, `assetId`, `correlationId`).
- POST-3. Стан бізнес-даних не змінено (операція лише читає `access_db`).

**Альтернативні потоки.**

| ID | Умова | Старт | Кроки | Повернення |
| :--- | :--- | :--- | :--- | :--- |
| AF-01 | Курсів більше, ніж уміщує сторінка | Крок 1 | 1a. Відповідь містить `nextCursor`. 1b. SPA під час прокручування запитує наступну сторінку з `cursor`. | Крок 2 |
| AF-02 | Курс щойно оплачено, Access Grant ще не створено | Крок 1 | 1a. Курсу немає в переліку, але останнє замовлення має статус `PAID`. 1b. SPA показує «Доступ надається» і повторює запит через 2 с. | Крок 1 |
| AF-03 | Строк дії посилання минув до завантаження | Крок 7 | 7a. Сховище повертає 403 `Request has expired`. 7b. SPA автоматично запитує нове посилання. | Крок 3 |

**Потоки винятків.**

| ID | Умова | Старт | Реакція системи | Відкат / компенсація |
| :--- | :--- | :--- | :--- | :--- |
| EF-01 | Access token недійсний | Крок 4 | **401**; SPA виконує refresh і повторює запит. | Стан не змінювався. |
| EF-02 | Немає активного Access Grant (не куплено або `REVOKED`) | Крок 5 | **403** `application/problem+json`; запис в аудит-лог. | Посилання не генерується. |
| EF-03 | Файл не належить курсу або не існує | Крок 5 | **404**. | Посилання не генерується. |
| EF-04 | Перевищено ліміт запитів | Крок 4 | **429** з `Retry-After`; SPA повторює запит після паузи. | Стан не змінювався. |
| EF-05 | SeaweedFS недоступний | Крок 7 | Підпис URL формується локально, тому крок 6 успішний; на кроці 7 браузер отримує помилку, SPA показує «Сховище тимчасово недоступне». | Не потрібен: операція не змінює даних. |

---

## 2.7. Проєктування та моделювання баз даних

Шар збереження даних спроєктовано за принципом **database-per-service** ([C4 Level 2](#diagram-level2)). Кожен мікросервіс володіє власною базою; зовнішні ключі (FK) існують лише всередині однієї бази. Зв'язки між сутностями різних мікросервісів реалізовано **логічними посиланнями за UUID** без FK. Узгодженість між базами забезпечують доменні події Kafka ([ADR-001](./adr/0001-choice-of-technology.md)).

**Загальні правила моделі даних (PostgreSQL 16):**

| Правило | Рішення | Обґрунтування |
| :--- | :--- | :--- |
| Первинні ключі | `uuid` (UUIDv7, генерується застосунком) | Глобальна унікальність між мікросервісами; UUIDv7 впорядкований за часом, тому вставки в B-tree індекс не фрагментують його, на відміну від UUIDv4. |
| Грошові суми | `integer` у мінімальних одиницях (`*_minor`) + `char(3)` валюта | Виключає похибки `float`; узгоджено з полем `amountMinor` API. |
| Дата й час | `timestamptz` (UTC) | Однозначне порівняння строків дії (`expires_at`, TTL JWT). |
| Перелічення | типи `ENUM` PostgreSQL | Обмеження допустимих станів на рівні БД. |
| Конкурентні зміни | поле `version` (optimistic locking) | Захист від втрачених оновлень при паралельних запитах. |
| Технічні поля | `created_at`, `updated_at`; `deleted_at` лише для `courses` | Аудит змін; soft delete для курсів, на які посилаються замовлення. |

### 2.7.1. identity_db (Identity Service)

```mermaid
erDiagram
  USERS ||--o{ REFRESH_TOKENS : "має сесії"
  USERS {
    uuid id PK "UUIDv7"
    varchar(254) email UK "lower(email), UNIQUE"
    varchar(255) password_hash "Argon2id"
    varchar(100) display_name
    user_role role "ENUM: STUDENT, AUTHOR, ADMIN"
    user_status status "ENUM: ACTIVE, BLOCKED, ANONYMIZED"
    smallint failed_login_attempts "лічильник у вікні 15 хв"
    timestamptz first_failed_login_at "NULL, початок вікна"
    timestamptz locked_until "NULL, тимчасове блокування"
    timestamptz created_at
    timestamptz updated_at
    timestamptz anonymized_at "NULL, GDPR"
    int version "optimistic lock"
  }
  REFRESH_TOKENS {
    uuid id PK
    uuid user_id FK "ON DELETE CASCADE"
    char(64) token_hash UK "SHA-256 hex"
    uuid family_id "ланцюжок ротації"
    timestamptz expires_at
    timestamptz revoked_at "NULL"
    timestamptz created_at
  }
```

| Поле | Тип | Обмеження | Опис |
| :--- | :--- | :--- | :--- |
| `users.id` | uuid | PK | Ідентифікатор користувача; передається в JWT як `sub`. |
| `users.email` | varchar(254) | UNIQUE (`lower(email)`), NOT NULL | Логін; після анонімізації замінюється на `anonymized+<id>@invalid`. |
| `users.password_hash` | varchar(255) | NOT NULL | Хеш Argon2id ([SRS-NFR-SEC-03](./srs.md#srs-nfr-sec-03)). |
| `users.role` | user_role | NOT NULL, DEFAULT `STUDENT` | RBAC ([SRS-FUN-04](./srs.md#srs-fun-04)). |
| `users.status` | user_status | NOT NULL | `ANONYMIZED` після запиту GDPR ([SRS-FUN-05](./srs.md#srs-fun-05)). |
| `users.failed_login_attempts`, `first_failed_login_at`, `locked_until` | smallint, timestamptz | NOT NULL DEFAULT 0; NULL; NULL | Захист від перебору: 10 невдалих входів за 15 хв блокують обліковий запис на 15 хв ([2.4.2](#242-автентифікація-та-керування-сесіями)). |
| `users.version` | int | NOT NULL, DEFAULT 0 | Optimistic locking (зокрема для лічильника невдалих входів при паралельних запитах). |
| `refresh_tokens.token_hash` | char(64) | UNIQUE | SHA-256 токена; відкритий токен не зберігається. |
| `refresh_tokens.family_id` | uuid | NOT NULL, INDEX | Ланцюжок ротації: повторне використання відкликаного токена анулює всю сім'ю ([SRS-FUN-03](./srs.md#srs-fun-03)). |
| `refresh_tokens.expires_at`, `revoked_at` | timestamptz | `revoked_at` NULL | TTL 7 діб ([SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02)). |

### 2.7.2. course_db (Course Service — Command side)

```mermaid
erDiagram
  CATEGORIES ||--o{ COURSES : "класифікує"
  COURSES ||--|{ LESSONS : "містить"
  LESSONS ||--o{ COURSE_ASSETS : "має файли"
  COURSES ||--o{ COURSE_TAGS : ""
  TAGS ||--o{ COURSE_TAGS : ""
  COURSES {
    uuid id PK
    uuid author_id "логічне посилання на identity.users"
    smallint category_id FK
    varchar(200) title
    text description
    int price_minor "копійки, CHECK >= 0"
    char(3) currency "ISO 4217"
    course_status status "ENUM: DRAFT, PUBLISHED, ARCHIVED"
    timestamptz published_at "NULL"
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at "NULL, soft delete"
    int version "optimistic lock, версія події"
  }
  CATEGORIES {
    smallint id PK
    varchar(50) slug UK
    varchar(100) name
  }
  TAGS {
    int id PK
    varchar(50) slug UK
  }
  COURSE_TAGS {
    uuid course_id PK, FK
    int tag_id PK, FK
  }
  LESSONS {
    uuid id PK
    uuid course_id FK
    smallint position "UNIQUE(course_id, position)"
    varchar(200) title
    timestamptz created_at
  }
  COURSE_ASSETS {
    uuid id PK
    uuid lesson_id FK
    varchar(512) object_key UK "ключ у SeaweedFS"
    varchar(100) content_type
    bigint size_bytes
    char(64) checksum_sha256
    timestamptz created_at
  }
  OUTBOX {
    uuid id PK "eventId"
    varchar(50) aggregate_type
    uuid aggregate_id "ключ партиції Kafka"
    varchar(100) event_type
    jsonb payload
    jsonb headers "correlationId"
    timestamptz created_at
    timestamptz published_at "NULL"
    smallint attempts
    timestamptz next_attempt_at
  }
```

| Поле | Тип | Обмеження | Опис |
| :--- | :--- | :--- | :--- |
| `courses.author_id` | uuid | NOT NULL, INDEX | Логічне посилання на `identity_db.users.id`. |
| `courses.category_id` | smallint | FK → `categories.id` | Нормалізований довідник замість рядка (3NF). |
| `courses.price_minor` | int | CHECK (`price_minor` ≥ 0) | Ціна в копійках. |
| `courses.status` | course_status | NOT NULL | У каталог потрапляють лише `PUBLISHED`. |
| `courses.deleted_at` | timestamptz | NULL | Soft delete. |
| `courses.version` | int | NOT NULL | Збільшується при кожній зміні; передається в `CourseUpserted.version`. |
| `course_tags` | (uuid, int) | PK (`course_id`, `tag_id`) | Зв'язок M:N курсів і тегів. |
| `lessons.position` | smallint | UNIQUE (`course_id`, `position`) | Порядок уроків. |
| `course_assets.object_key` | varchar(512) | UNIQUE | Ключ об'єкта в SeaweedFS ([SRS-FUN-08](./srs.md#srs-fun-08)). |
| `outbox.*` | — | INDEX (`published_at`, `next_attempt_at`) WHERE `published_at` IS NULL | Transactional Outbox; структура ідентична в `order_db`. |

### 2.7.3. order_db (Order Service — Command side)

```mermaid
erDiagram
  ORDERS ||--|{ ORDER_STATUS_HISTORY : "журнал переходів"
  COURSE_SNAPSHOT ||--o{ ORDERS : "ціна на момент покупки"
  ORDERS {
    uuid id PK
    uuid user_id "логічне посилання на identity.users"
    uuid course_id FK
    uuid client_request_id "Idempotency-Key, UNIQUE(user_id, client_request_id)"
    order_status status "ENUM: PENDING, PAID, EXPIRED, PAYMENT_FAILED"
    int amount_minor "CHECK >= 0"
    char(3) currency
    varchar(255) psp_payment_id "NULL"
    timestamptz expires_at "created_at + 30 хв"
    timestamptz paid_at "NULL"
    timestamptz created_at
    timestamptz updated_at
    int version "optimistic lock"
  }
  ORDER_STATUS_HISTORY {
    bigint id PK "IDENTITY"
    uuid order_id FK
    order_status from_status "NULL для першого запису"
    order_status to_status
    varchar(50) reason "CREATED, PSP_CALLBACK, RECONCILE, TTL, AMOUNT_MISMATCH"
    timestamptz changed_at
  }
  COURSE_SNAPSHOT {
    uuid course_id PK "з події CourseUpserted"
    varchar(200) title
    int price_minor
    char(3) currency
    boolean is_published
    int source_version "версія події, захист від застарілих"
    timestamptz updated_at
  }
  PSP_WEBHOOK_EVENTS {
    varchar(255) event_id PK "ідентифікатор події PSP"
    varchar(50) event_type
    timestamptz received_at
  }
  OUTBOX {
    uuid id PK "eventId"
    varchar(50) aggregate_type
    uuid aggregate_id "ключ партиції = orderId"
    varchar(100) event_type "OrderCreated, PaymentConfirmed"
    jsonb payload
    jsonb headers
    timestamptz created_at
    timestamptz published_at "NULL"
    smallint attempts
    timestamptz next_attempt_at
  }
```

| Поле | Тип | Обмеження | Опис |
| :--- | :--- | :--- | :--- |
| `orders.user_id` | uuid | NOT NULL | Логічне посилання на `identity_db.users.id` (з JWT). |
| `orders.course_id` | uuid | FK → `course_snapshot.course_id` | Знімок курсу в межах тієї самої БД. |
| `orders.client_request_id` | uuid | UNIQUE (`user_id`, `client_request_id`) | Значення заголовка `Idempotency-Key`. |
| `orders.status` | order_status | NOT NULL | `PENDING`, `PAID`, `EXPIRED`, `PAYMENT_FAILED`. |
| `orders.amount_minor`, `currency` | int, char(3) | CHECK ≥ 0 | Ціна на момент покупки. Навмисна копія з `course_snapshot`, а не надлишковість: ціна курсу може змінитися після покупки. |
| `orders.psp_payment_id` | varchar(255) | NULL | Ідентифікатор платежу LiqPay; замовлення знаходиться за власним `id`, який передається в LiqPay як `order_id` ([А3](#2333-алгоритм-а3-обробка-callback-liqpay)). |
| `orders.expires_at` | timestamptz | NOT NULL | `created_at` + 30 хв ([SRS-FUN-18](./srs.md#srs-fun-18)). |
| — | — | UNIQUE (`user_id`, `course_id`) WHERE `status` = `'PENDING'` | Частковий індекс: не більше одного активного замовлення на курс ([SRS-FUN-14](./srs.md#srs-fun-14)). |
| `order_status_history` | — | FK → `orders.id` | Аудит-лог переходів станів. |
| `course_snapshot.source_version` | int | NOT NULL | Подія з меншою версією ігнорується (захист від застарілих подій). |
| `psp_webhook_events.event_id` | varchar(255) | PK | Ідемпотентність вебхука PSP. |

### 2.7.4. access_db (Access Service)

```mermaid
erDiagram
  ASSET_SNAPSHOT }o--|| ACCESS_GRANTS : "course_id (логічний зв'язок)"
  ACCESS_GRANTS {
    uuid id PK
    uuid user_id "логічне посилання"
    uuid course_id "логічне посилання"
    uuid order_id UK "одне замовлення - один доступ"
    grant_status status "ENUM: ACTIVE, REVOKED"
    timestamptz granted_at
    timestamptz revoked_at "NULL"
    int version
  }
  PROCESSED_EVENTS {
    uuid event_id PK "Idempotent Consumer"
    varchar(100) event_type
    timestamptz processed_at
  }
  ASSET_SNAPSHOT {
    uuid asset_id PK "з події CourseUpserted"
    uuid course_id "індекс"
    varchar(512) object_key
    varchar(100) content_type
    int source_version
  }
```

| Поле | Тип | Обмеження | Опис |
| :--- | :--- | :--- | :--- |
| `access_grants.order_id` | uuid | UNIQUE | Одне оплачене замовлення — один доступ. |
| — | — | UNIQUE (`user_id`, `course_id`) | Повторна купівля курсу не створює другого доступу. |
| `access_grants.status` | grant_status | NOT NULL | `ACTIVE`, `REVOKED`. |
| `processed_events.event_id` | uuid | PK | Idempotent Consumer ([SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02)). |
| `asset_snapshot.object_key` | varchar(512) | NOT NULL | Знімок файлів курсу з `CourseUpserted` для генерації presigned URL без виклику Course Service. |

### 2.7.5. catalog_read_model (Redis 7, Catalog Query Service)

Read-модель денормалізована під запити каталогу ([SRS-FUN-11](./srs.md#srs-fun-11), [SRS-FUN-12](./srs.md#srs-fun-12)): картка курсу зберігається як HASH, фасетні фільтри — як ZSET-індекси. Запит із кількома фільтрами виконується через `ZINTERSTORE` у тимчасовий ключ (TTL 30 с) і `ZRANGE … BYSCORE LIMIT`.

```mermaid
classDiagram
  direction LR
  class CourseHash {
    <<HASH course:«courseId»>>
    +string id
    +string title
    +string authorId
    +string category
    +string tags  JSON array
    +int priceMinor
    +string currency
    +string publishedAt  ISO 8601
    +int version
  }
  class CategoryIndex {
    <<ZSET idx:category:«slug»>>
    +member courseId
    +score publishedAt epoch ms
  }
  class TagIndex {
    <<ZSET idx:tag:«slug»>>
    +member courseId
    +score publishedAt epoch ms
  }
  class AuthorIndex {
    <<ZSET idx:author:«authorId»>>
    +member courseId
    +score publishedAt epoch ms
  }
  class PriceIndex {
    <<ZSET idx:price>>
    +member courseId
    +score priceMinor
  }
  class PublishedIndex {
    <<ZSET idx:published>>
    +member courseId
    +score publishedAt epoch ms
  }
  CategoryIndex ..> CourseHash : courseId
  TagIndex ..> CourseHash : courseId
  AuthorIndex ..> CourseHash : courseId
  PriceIndex ..> CourseHash : courseId
  PublishedIndex ..> CourseHash : courseId
```

| Ключ | Тип Redis | Вміст | Оновлення |
| :--- | :--- | :--- | :--- |
| `course:<courseId>` | HASH | Поля картки курсу, `version` | `HSET` при `CourseUpserted`, якщо `event.version` > `version` |
| `idx:category:<slug>`, `idx:tag:<slug>`, `idx:author:<authorId>` | ZSET | `courseId`, score = `publishedAt` | `ZADD` / `ZREM` при зміні категорії, тегів або статусу |
| `idx:price` | ZSET | `courseId`, score = `priceMinor` | Фільтр `priceMin` / `priceMax` через `BYSCORE` |
| `idx:published` | ZSET | `courseId`, score = `publishedAt` | Сортування та курсорна пагінація |

### 2.7.6. План індексування

| БД | Індекс | Тип | Запит / вимога |
| :--- | :--- | :--- | :--- |
| identity_db | `UNIQUE (lower(email))` | B-tree (expression) | Логін без урахування регістру |
| identity_db | `refresh_tokens (token_hash)` UNIQUE, `(family_id)` | B-tree | Ротація та відкликання сім'ї токенів |
| course_db | `courses (author_id)`, `(status, published_at)` | B-tree | Список курсів автора; вибірка опублікованих |
| course_db, order_db | `outbox (next_attempt_at) WHERE published_at IS NULL` | B-tree, partial | Вибірка Outbox Relay без сканування опублікованих записів ([А1](#2331-алгоритм-а1-outbox-relay)) |
| order_db | `orders (user_id, course_id) WHERE status = 'PENDING'` UNIQUE | B-tree, partial | [SRS-FUN-14](./srs.md#srs-fun-14) |
| order_db | `orders (status, expires_at) WHERE status = 'PENDING'` | B-tree, partial | `ExpireOrdersJob` ([SRS-FUN-18](./srs.md#srs-fun-18)) |
| order_db | `orders (status, created_at) WHERE status IN ('PENDING', 'EXPIRED')` | B-tree, partial | Вибірка `ReconcilePaymentsJob` ([ADR-004](./adr/0004-payment-provider-liqpay.md)) |
| access_db | `access_grants (user_id, course_id)` UNIQUE | B-tree | Перевірка доступу перед видачею URL ([SRS-FUN-23](./srs.md#srs-fun-23)) |
| access_db | `asset_snapshot (course_id)` | B-tree | Перелік файлів курсу |

GIN та векторні індекси (HNSW) не застосовуються: повнотекстовий і семантичний пошук не входять до вимог SRS, фасетні фільтри обслуговуються Redis.

---

## 2.8. Інтеграційний аудит, верифікація та трасування

Проведено наскрізну перевірку узгодженості артефактів: моделі даних ([2.7](#27-проєктування-та-моделювання-баз-даних)), API-контракту ([2.5](#25-специфікація-міжсервісних-контрактів-api), [openapi.yaml](./api/openapi.yaml)), алгоритмів ([2.3.3](#233-алгоритми-критичних-вузлів)), моделі безпеки ([2.4](#24-безпека-застосунку-appsec)) та сценаріїв використання ([2.6](#26-моделювання-сценаріїв-використання-use-cases)). Розбіжності 1–6 виявлено під час проєктування даних і алгоритмів, 7–10 — під час консолідації розділу, 11–12 — під час підготовки до реалізації.

### 2.8.1. Виявлені та усунені розбіжності

| № | Тип | Розбіжність | Виправлення |
| :--- | :--- | :--- | :--- |
| 1 | Logic → Data/API | Алгоритм А3 використовує статус `PAYMENT_FAILED`; ENUM `order_status` і схема `OrderStatus` містили лише `PENDING`, `PAID`, `EXPIRED`. | Додано `PAYMENT_FAILED` у БД та API; додано вимогу [SRS-FUN-27](./srs.md#srs-fun-27), уточнено [SRS-FUN-17](./srs.md#srs-fun-17). |
| 2 | Logic → Data | А3 перевіряє дублікат вебхука в `psp_webhook_events`, таблиці не було в `order_db`. | Додано таблицю `psp_webhook_events`. |
| 3 | API → Data | `POST /orders` приймає `Idempotency-Key`, у таблиці `orders` не було поля для його збереження. | Додано `orders.client_request_id` та `UNIQUE (user_id, client_request_id)`. |
| 4 | API → Data / Architecture | `POST …/download-url` потребує `object_key` файлу, але `access_db` не містила даних про файли, а Access Service не споживав `course.events`. | Додано `asset_snapshot`; Access Service підписано на `course.events` (оновлено [C4 Level 2](#diagram-level2)); `CourseUpserted.assets[]` додано в контракт подій. |
| 5 | API → Data | Чернетка API передавала ціну як `price: number` (float), у БД — `int` у копійках. | Введено схему `Money { amountMinor: int32, currency }`. |
| 6 | Logic → Data | А1 вибирає записи за `next_attempt_at` і змінює `attempts`; у таблиці `outbox` цих полів не було. | Додано `outbox.attempts`, `outbox.next_attempt_at` і частковий індекс. |
| 7 | Use Case → API | UC-05 «Зареєструватися», UC-06 «Увійти в систему» та ліміт входів [SRS-NFR-SEC-04](./srs.md#srs-nfr-sec-04) не мали маршрутів у контракті. | Додано API-REQ-01…03 (`/auth/register`, `/auth/login`, `/auth/refresh`), схеми `RegisterRequest`, `LoginRequest`, `TokenResponse`, `UserProfile` і схему безпеки `refreshCookie`. |
| 8 | Security → API | Rate Limiting Gateway діє на всі маршрути, але 429 було задокументовано лише для 4 із 7 операцій; ліміт розміру тіла не мав коду відповіді. | Відповідь 429 з `Retry-After` додано до всіх операцій, 413 `PayloadTooLarge` — до всіх `POST` із тілом. |
| 9 | Security (IDOR) → API | `GET /orders/{orderId}` повертав 403 для чужого замовлення, тобто підтверджував його існування. | Чуже замовлення → 404; 403 — лише для недостатньої ролі ([2.4.3](#243-авторизація-rbac-та-захист-від-idor)). |
| 10 | Architecture → API | Gateway приймає вебхук лише з IP-адрес PSP, але відповідь 403 не була описана в контракті. | До `POST /webhooks/psp` додано 403; IP-allowlist задокументовано в [2.5.5](#255-потоки-даних-та-політики-периметра-data-flows). |
| 11 | Architecture → API / Logic / Data | Обраний провайдер LiqPay передає callback формою `data` + `signature` (SHA1) без часової мітки та знаходить замовлення за `order_id`, а контракт і А3 описували JSON з HMAC-SHA256 і пошук за `sessionId`. | [ADR-004](./adr/0004-payment-provider-liqpay.md): новий контракт API-REQ-08, переписаний А3 із серверною перевіркою статусу, `ReconcilePaymentsJob`; поле `orders.psp_session_id` вилучено. |
| 12 | Architecture → Supply chain | MinIO Community Edition більше не підтримується, що суперечить [SRS-NFR-SEC-08](./srs.md#srs-nfr-sec-08). | [ADR-003](./adr/0003-object-storage-seaweedfs.md): SeaweedFS (S3 API) без змін моделі даних і API. |

### 2.8.2. Матриця перехресної відповідності

| Сутність / атрибут | БД | API | Алгоритм |
| :--- | :--- | :--- | :--- |
| Ідентифікатори | `uuid` | `string, format: uuid` | `E.orderId`, `O.id` |
| Сума та валюта | `amount_minor int`, `currency char(3)` | `Money.amountMinor int32`; у LiqPay — десяткове `amount` (`ToMinor`) | А3, крок 11 |
| Статус замовлення | ENUM `order_status` (4 значення) | `OrderStatus` (4 значення) | А3, кроки 9–12 |
| Дата й час | `timestamptz` | `string, format: date-time` | `Now`, `paid_at` |
| Ідемпотентність callback | `psp_webhook_events.event_id` = `payment_id:status` | `LiqPayCallback.data` → `payment_id`, `status` | А3, крок 7 |
| Ідемпотентність події | `processed_events.event_id` = `outbox.id` | конверт події `eventId` | А1 → А2, крок 5 |
| Доступ до файлу | `access_grants`, `asset_snapshot` | `download-url`, 403 без доступу | — |

### 2.8.3. Production Readiness Report

| Перевірка | Результат |
| :--- | :--- |
| Кожне поле запитів і відповідей API має джерело в БД або обчислюється | Пройдено |
| Типи даних БД і API збігаються за семантикою та розмірністю | Пройдено |
| Кожна сутність, змінна та статус в алгоритмах присутні в БД і API | Пройдено |
| Для кожного ендпоінта задокументовано 4xx/5xx і схему безпеки | Пройдено |
| Алгоритми мають обмежені цикли та обробку помилок БД і зовнішніх систем | Пройдено |
| Між БД різних мікросервісів немає FK і прямих запитів | Пройдено |
| `openapi.yaml`: YAML валідний, усі `$ref` розв'язуються, path-параметри оголошено | Пройдено (автоматична перевірка скриптом) |
| Діаграми Mermaid компілюються без помилок | Пройдено (`mmdc`, Mermaid 11) |
| Карта маршрутів API-REQ-01…10 збігається з `openapi.yaml` (метод, шлях, тіло, успішний код) | Пройдено (автоматична перевірка скриптом) |
| Кожен крок Happy Path UC-01, UC-02 спирається на маршрут API, компонент і таблицю БД | Пройдено |
| Кожна категорія OWASP Top 10:2021 має щонайменше один захід | Пройдено ([2.4.9](#249-відповідність-owasp-top-102021)) |
| Markdown-документація проходить `markdownlint` | Пройдено (GitHub Actions `docs-linter`) |

**Висновок.** Критичних блокерів (showstoppers) не виявлено; специфікації Розділу 2 узгоджені та готові до реалізації в Розділі 3. Залишкові ризики, винесені на етап реалізації: доставка callback LiqPay на локальне розгортання (тунель або `ReconcilePaymentsJob`, [ADR-004](./adr/0004-payment-provider-liqpay.md)); навантажувальна перевірка `ZINTERSTORE` для комбінованих фільтрів каталогу при 600 RPS ([SRS-NFR-PERF-02](./srs.md#srs-nfr-perf-02)); специфікація адміністративного API та API автора (`openapi-admin.yaml`); відмовостійкість Kafka з одним брокером у середовищі [SRS-NFR-ENV-01](./srs.md#srs-nfr-env-01).

### 2.8.4. Матриця трасування «Вимога → Архітектурний елемент»

| Вимога | Контейнер (Level 2) | Компонент (Level 3), маршрут, прецедент | Рішення |
| :--- | :--- | :--- | :--- |
| [SRS-FUN-01](./srs.md#srs-fun-01)…[SRS-FUN-03](./srs.md#srs-fun-03) | Identity Service, identity_db | API-REQ-01…03; UC-05, UC-06 | — |
| [SRS-FUN-04](./srs.md#srs-fun-04) | Identity Service, усі сервіси | JwtAuthGuard + RolesGuard | — |
| [SRS-FUN-10](./srs.md#srs-fun-10) | Catalog Query Service, Redis, Kafka | — | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-13](./srs.md#srs-fun-13) | Order Service | CreateOrderHandler, Order Aggregate; API-REQ-06; UC-01 | — |
| [SRS-FUN-14](./srs.md#srs-fun-14) | Order Service | CreateOrderHandler, GlobalExceptionFilter | — |
| [SRS-FUN-15](./srs.md#srs-fun-15) | Order Service, PostgreSQL | TypeOrmUnitOfWork | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-16](./srs.md#srs-fun-16) | Order Service, PSP | PspPaymentAdapter | — |
| [SRS-FUN-17](./srs.md#srs-fun-17) | Order Service | PaymentWebhookController, PspSignatureGuard, ConfirmPaymentHandler; API-REQ-08; UC-14 | — |
| [SRS-FUN-18](./srs.md#srs-fun-18) | Order Service | ExpireOrdersJob; UC-13 | — |
| [SRS-FUN-19](./srs.md#srs-fun-19) | Order Service, Kafka | OutboxRelay, KafkaProducerAdapter | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-22](./srs.md#srs-fun-22) | Access Service, access_db | — | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-23](./srs.md#srs-fun-23) | Access Service, SeaweedFS | API-REQ-10; UC-02, UC-15 | — |
| [SRS-NFR-SEC-03](./srs.md#srs-nfr-sec-03) | Identity Service | Argon2id ([2.4.2](#242-автентифікація-та-керування-сесіями)) | — |
| [SRS-NFR-SEC-04](./srs.md#srs-nfr-sec-04) | API Gateway | Зони `limit_req` `api`, `auth`, `psp` ([2.5.5](#255-потоки-даних-та-політики-периметра-data-flows)) | — |
| [SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05) | Order Service | PspSignatureGuard | — |
| [SRS-NFR-SEC-06](./srs.md#srs-nfr-sec-06) | Усі бекенд-сервіси | ValidationPipe, DTO без службових полів (Mass Assignment) | — |
| [SRS-NFR-SEC-08](./srs.md#srs-nfr-sec-08) | CI (GitHub Actions) | Trivy, Dependabot ([2.4.8](#248-безпека-ланцюга-постачання)) | — |
| [SRS-NFR-SEC-09](./srs.md#srs-nfr-sec-09) | Усі бекенд-сервіси | Аудит-лог, Pino `redact` ([2.4.7](#247-аудит-логування)) | — |
| [SRS-NFR-OBS-02](./srs.md#srs-nfr-obs-02) | API Gateway, усі сервіси | CorrelationId & Metrics Interceptor | — |

---

## Висновки до розділу 2

1. На основі драйверів SRS (асиметричне навантаження 80/20, p95 ≤ 120 мс для читання, 0 втрачених подій, ізоляція відмов) обґрунтовано гібридний архітектурний стиль: мікросервіси за bounded contexts, асинхронна взаємодія через Apache Kafka та CQRS із read-моделлю в Redis. Порівняння з модульним монолітом і синхронними мікросервісами дало 14 балів проти 12 і 10. Ризики стилю (Kafka як єдина точка відмови, eventual consistency, обмеження одного хоста) компенсовано Transactional Outbox, ідемпотентними консюмерами та бюджетом ресурсів ≈ 7 ГБ із 16 ГБ.
2. Архітектуру описано за моделлю C4 на трьох рівнях: контекст (3 актори, PSP), контейнери (5 незалежних мікросервісів із власними БД, API Gateway, Kafka, SeaweedFS, засоби моніторингу) і компонентна структура Order Service за Clean Architecture з однонаправленими залежностями Inbound → Core ← Outbound.
3. Для трьох критичних вузлів (Outbox Relay, Idempotent Consumer з Retry і DLQ, обробка вебхука PSP) розроблено алгоритми з обмеженими циклами та обробкою відмов БД і зовнішніх систем.
4. Спроєктовано модель безпеки за OWASP Top 10:2021: Argon2id, JWT RS256 із ротацією refresh token, RBAC Guards із фільтром за власником проти IDOR, захист від Mass Assignment через DTO і `ValidationPipe`, обмеження частоти та розміру запитів, аудит-лог і контроль вразливостей Trivy і Dependabot.
5. Зовнішній контракт специфіковано в OpenAPI 3.0.3: 10 маршрутів API-REQ-01…10 з однозначним відображенням на контейнери, лімітами тіла запиту, політиками CORS, курсорною пагінацією та кодами помилок RFC 9457.
6. Побудовано діаграму прецедентів (15 прецедентів, 6 акторів) і детальні специфікації UC-01 «Купити курс» та UC-02 «Отримати матеріал курсу» з передумовами, постумовами, 6 альтернативними потоками і 14 потоками винятків із задокументованими відкатами.
7. Спроєктовано 4 реляційні бази PostgreSQL і read-модель Redis за принципом database-per-service; міжсервісні зв'язки реалізовано логічними посиланнями за UUID і доменними подіями.
8. Інтеграційний аудит виявив і усунув 12 розбіжностей між даними, API, алгоритмами та сценаріями; критичних блокерів не залишилося. Документацію Розділу 2 перевіряє автоматичний лінтер Markdown у GitHub Actions, тож проєктні специфікації готові до реалізації в Розділі 3.
