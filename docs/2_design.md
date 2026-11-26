# РОЗДІЛ 2. ПРОЄКТУВАННЯ АРХІТЕКТУРИ СИСТЕМИ

> Архітектура описана за ієрархічною моделлю C4 (Simon Brown) за підходом Diagrams-as-Code (Mermaid.js).
> Вхідний контракт вимог — [Специфікація вимог (SRS)](./srs.md). Архітектурні компроміси — каталог [ADR](./adr/).
>
> **Нотація.** Діаграми виконано синтаксисом `flowchart` Mermaid з нотацією C4: тип елемента вказано в квадратних дужках (`[Person]`, `[Container: …]`, `[Component]`), технологія/протокол зв'язку — у підписі стрілки. Колір: темно-синій — актори, синій — контейнери системи, сірий — зовнішні системи та контейнери поза межами діаграми.

## Зміст

- [2.1. Контекстне та контейнерне моделювання системи (C4 Model)](#21-контекстне-та-контейнерне-моделювання-системи-c4-model)
  - [2.1.1. C4 Level 1 — System Context Diagram](#211-c4-level-1--system-context-diagram)
  - [2.1.2. C4 Level 2 — Container Diagram](#212-c4-level-2--container-diagram)
- [2.2. Компонентне моделювання критичного сервісу системи](#22-компонентне-моделювання-критичного-сервісу-системи)
- [2.3. Документування архітектурних рішень (Architecture Decision Records)](#23-документування-архітектурних-рішень-architecture-decision-records)
- [2.4. Проєктування та моделювання баз даних](#24-проєктування-та-моделювання-баз-даних)
- [2.5. Специфікація міжсервісних контрактів (API)](#25-специфікація-міжсервісних-контрактів-api)
- [2.6. Моделювання логіки критичних вузлів](#26-моделювання-логіки-критичних-вузлів)
- [2.7. Інтеграційний аудит та верифікація цілісності доменів](#27-інтеграційний-аудит-та-верифікація-цілісності-доменів)
- [2.8. Матриця трасування «Вимога → Архітектурний елемент»](#28-матриця-трасування-вимога--архітектурний-елемент)

---

## 2.1. Контекстне та контейнерне моделювання системи (C4 Model)

<a id="diagram-level1"></a>

### 2.1.1. C4 Level 1 — System Context Diagram

```mermaid
flowchart TB
  student["<b>Студент / Покупець</b><br/>[Person]<br/>Шукає курси, оплачує замовлення,<br/>отримує доступ до матеріалів"]
  author["<b>Автор курсу</b><br/>[Person]<br/>Публікує курси та матеріали"]
  admin["<b>Адміністратор платформи</b><br/>[Person]<br/>Керує ролями, контролює Outbox/DLQ і метрики"]
  platform["<b>Платформа електронної комерції цифрових курсів</b><br/>[Software System: мікросервісна архітектура]<br/>5 незалежних NestJS-мікросервісів із власними БД,<br/>CQRS + Event-Driven (Apache Kafka)"]
  psp["<b>Платіжний провайдер (PSP)</b><br/>[External System]<br/>Hosted Checkout, sandbox-режим,<br/>вебхуки з HMAC-підписом"]

  student -- "Каталог, замовлення, доступ<br/>[HTTPS / REST, JSON]" --> platform
  author -- "Керування курсами, завантаження файлів<br/>[HTTPS / REST, multipart/form-data]" --> platform
  admin -- "Адміністрування, моніторинг<br/>[HTTPS / REST, JSON]" --> platform
  platform -- "Створення checkout-сесії<br/>[HTTPS / REST, JSON]" --> psp
  psp -- "Вебхук результату оплати<br/>[HTTPS POST, HMAC-SHA256]" --> platform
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
| Платформа → PSP | HTTPS / REST, JSON | Створення checkout-сесії ([SRS-FUN-16](./srs.md#srs-fun-16)). |
| PSP → Платформа | HTTPS POST, підпис HMAC-SHA256 | Вебхук результату оплати ([SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05)). |
| Студент → PSP | HTTPS, redirect | Введення платіжних даних на стороні PSP ([SRS-NFR-SEC-07](./srs.md#srs-nfr-sec-07)). |

<a id="diagram-level2"></a>

### 2.1.2. C4 Level 2 — Container Diagram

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
  minio[("<b>Object Storage</b><br/>[MinIO, S3 API]")]
  obs["<b>Observability</b><br/>[Prometheus + Grafana]"]

  user -- "HTTPS / REST, JSON · TLS 1.3" --> gw
  psp -- "Вебхук: HTTPS POST, HMAC-SHA256" --> gw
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
| Course Service | NestJS (Command side) | Зміна курсів авторами, завантаження файлів у MinIO, запис `CourseUpserted` в Outbox. | [SRS-FUN-07](./srs.md#srs-fun-07), [SRS-FUN-08](./srs.md#srs-fun-08), [SRS-FUN-09](./srs.md#srs-fun-09) |
| Catalog Query Service | NestJS (Query side) | Проєкція `course.events` у read-модель Redis; пошук і фільтрація без звернення до PostgreSQL. | [SRS-FUN-10](./srs.md#srs-fun-10), [SRS-FUN-11](./srs.md#srs-fun-11), [SRS-FUN-12](./srs.md#srs-fun-12), [SRS-NFR-PERF-02](./srs.md#srs-nfr-perf-02) |
| Order Service | NestJS (Command side) | Життєвий цикл замовлення, інтеграція з PSP, Transactional Outbox, Outbox Relay. Деталізація — [C4 Level 3](#diagram-level3). | [SRS-FUN-13](./srs.md#srs-fun-13)…[SRS-FUN-19](./srs.md#srs-fun-19), [SRS-NFR-PERF-03](./srs.md#srs-nfr-perf-03) |
| Access Service | NestJS | Idempotent Consumer `PaymentConfirmed` (таблиця `processed_events` з `UNIQUE(event_id)` в `access_db`), Access Grant, presigned URL. | [SRS-FUN-21](./srs.md#srs-fun-21)…[SRS-FUN-24](./srs.md#srs-fun-24), [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02) |
| Event Bus | Apache Kafka 4.x (KRaft) | Топіки `course.events`, `order.events`, `*.dlq`; 3 партиції, ключ `aggregateId`. Рішення — [ADR-001](./adr/0001-choice-of-technology.md). | [SRS-FUN-19](./srs.md#srs-fun-19), [SRS-FUN-20](./srs.md#srs-fun-20), [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01), [SRS-NFR-SCAL-02](./srs.md#srs-nfr-scal-02) |
| identity_db, course_db, order_db, access_db | PostgreSQL 16 | Окрема база даних кожного мікросервісу (database-per-service); кожен сервіс має власні облікові дані й міграції. | [SRS-NFR-REL-05](./srs.md#srs-nfr-rel-05) |
| catalog_read_model | Redis 7 | Read-модель каталогу (Hash + Sorted Set для фільтрів); належить лише Catalog Query Service. | [SRS-FUN-10](./srs.md#srs-fun-10) |
| Object Storage | MinIO (S3 API) | Приватний bucket з файлами матеріалів; доступ лише за presigned URL. | [SRS-FUN-08](./srs.md#srs-fun-08), [SRS-FUN-23](./srs.md#srs-fun-23) |
| Observability | Prometheus, Grafana | Збір метрик `/metrics` усіх сервісів і Kafka (consumer lag), дашборди для адміністратора. | [SRS-NFR-OBS-01](./srs.md#srs-nfr-obs-01), [SRS-NFR-PERF-04](./srs.md#srs-nfr-perf-04) |

#### Специфікація протоколів взаємодії

| Від → До | Протокол / порт | Примітка |
| :--- | :--- | :--- |
| Браузер → API Gateway | HTTPS (TLS 1.3) / 443, REST, JSON | Rate limiting: 20 req/s на IP; 5 req/хв на IP для `/api/auth/login`. |
| API Gateway → сервіси | HTTP/1.1 / 3000, REST, JSON | Внутрішня мережа Docker; заголовок `X-Correlation-Id`. |
| PSP → API Gateway | HTTPS POST / 443 | Тіло вебхука передається в Order Service без змін для перевірки HMAC. |
| Order Service → PSP | HTTPS / 443, REST, JSON | Timeout 3 с, 2 повтори, ключ ідемпотентності = `orderId`. |
| Кожен сервіс → власна БД | SQL / TCP 5432 (TypeORM, пул з'єднань) | Сервіс підключається лише до своєї бази. |
| Course, Order → Kafka | Kafka protocol / TCP 9092 | Лише через Outbox Relay; `acks=all`, idempotent producer. |
| Kafka → Catalog Query, Order, Access | Kafka protocol / TCP 9092 | Consumer groups `catalog-query`, `order-price-snapshot`, `access` (Access споживає `order.events` і `course.events` для знімка файлів). |
| Catalog Query → Redis | RESP / TCP 6379 | — |
| Course, Access → MinIO | S3 API / HTTP 9000 | Upload (Course), генерація presigned URL (Access). |
| Браузер → MinIO | HTTPS GET, presigned URL (на діаграмі не показано) | Строк дії 15 хв ([SRS-FUN-23](./srs.md#srs-fun-23)). |
| Сервіси → Identity Service | HTTP / JWKS (`/.well-known/jwks.json`) | Кешування публічного ключа на 10 хв; на діаграмі не показано для читабельності. |
| Prometheus → Gateway і всі сервіси | HTTP / Prometheus exposition format | Scrape кожні 15 с; на діаграмі показано один зв'язок. |

---

<a id="diagram-level3"></a>

## 2.2. Компонентне моделювання критичного сервісу системи

**Обраний сервіс:** мікросервіс Order Service (NestJS, TypeScript) із власною БД `order_db`. Обґрунтування вибору: сервіс одночасно виконує фінансову транзакцію, інтегрується із зовнішнім PSP, приймає вебхуки з неперевіреного периметра та є джерелом подій `OrderCreated` і `PaymentConfirmed`, від яких залежить видача доступу. Відмова або дефект цього сервісу безпосередньо порушує [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01) та [SRS-NFR-PERF-03](./srs.md#srs-nfr-perf-03).

```mermaid
flowchart TB
  gw["<b>API Gateway</b><br/>[Container: Nginx]"]
  kafkaIn[["<b>Event Bus</b><br/>[Apache Kafka]<br/>topic course.events"]]

  subgraph os["Мікросервіс Order Service [Container: NestJS, TypeScript] · окремий Docker-контейнер"]
    jwt["<b>JwtAuthGuard + RolesGuard</b><br/>[Guard]<br/>перевірка RS256, RBAC: STUDENT"]
    sig["<b>PspSignatureGuard</b><br/>[Guard]<br/>HMAC-SHA256, timestamp ≤ 5 хв"]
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

    agg["<b>Order Aggregate</b><br/>[Domain: Entity]<br/>PENDING → PAID / EXPIRED / PAYMENT_FAILED,<br/>генерує доменні події"]
    ports["<b>Ports</b><br/>[Domain: Interfaces]<br/>IOrderRepository, IUnitOfWork,<br/>IPaymentGateway, ICoursePriceReader"]

    uow["<b>TypeOrmUnitOfWork</b><br/>[Outbound Adapter]<br/>order + outbox в одній транзакції"]
    pspa["<b>PspPaymentAdapter</b><br/>[Outbound Adapter: HTTP client]<br/>timeout 3 с, 2 повтори"]
    price["<b>CoursePriceReader</b><br/>[Outbound Adapter]<br/>таблиця course_snapshot"]
    relay["<b>OutboxRelay</b><br/>[Background Worker]<br/>poll 500 мс, batch 100"]
    producer["<b>KafkaProducerAdapter</b><br/>[Outbound Adapter: kafkajs]<br/>acks=all, idempotent=true"]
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

  create & confirm & expire -- "бізнес-правила" --> agg
  create & confirm & expire -- "DI через інтерфейси" --> ports
  cons -- "DI: ICoursePriceReader" --> ports

  uow & pspa & price -. "implements" .-> ports
  uow -- "BEGIN; INSERT order; INSERT outbox; COMMIT<br/>[SQL / TCP 5432]" --> pg
  price -- "[SQL / TCP 5432]" --> pg
  pspa -- "створення checkout-сесії<br/>[HTTPS / REST, JSON]" --> psp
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
  class bus,create,confirm,expire appl
  class agg,ports dom
  class uow,pspa,price,relay,producer out
```

### Опис компонентів

| Компонент | Шар | Роль | Взаємодія |
| :--- | :--- | :--- | :--- |
| JwtAuthGuard + RolesGuard | Cross-cutting (Guard) | Перевірка підпису RS256 і строку дії JWT; перевірка ролі `STUDENT` для `POST /orders`. | Декоратор `@UseGuards`; публічний ключ — з JWKS Identity Service ([SRS-FUN-04](./srs.md#srs-fun-04), [SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02)). |
| PspSignatureGuard | Cross-cutting (Guard) | Перевірка HMAC-SHA256 підпису та часової мітки вебхука; відхилення — HTTP 401. | `@UseGuards` на `PaymentWebhookController` ([SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05)). |
| CorrelationId & Metrics Interceptor | Cross-cutting (Interceptor) | Прокидання `X-Correlation-Id` у логи та заголовки подій; гістограма `http_request_duration_seconds`. | Глобальний `APP_INTERCEPTOR` ([SRS-NFR-OBS-01](./srs.md#srs-nfr-obs-01), [SRS-NFR-OBS-02](./srs.md#srs-nfr-obs-02)). |
| ValidationPipe | Cross-cutting (Pipe) | Валідація DTO (`class-validator`), відхилення невідомих полів — HTTP 400. | Глобальний pipe ([SRS-NFR-SEC-06](./srs.md#srs-nfr-sec-06)). |
| GlobalExceptionFilter | Cross-cutting (Filter) | Відображення доменних помилок у коди HTTP (`OrderAlreadyExists` → 409); приховування stack trace. | Глобальний `APP_FILTER` ([SRS-FUN-14](./srs.md#srs-fun-14)). |
| OrdersController | Inbound | REST-адаптер: перетворює DTO на `CreateOrderCommand`. Не містить бізнес-логіки й не звертається до БД. | `CommandBus.execute()` |
| PaymentWebhookController | Inbound | REST-адаптер вебхука: перетворює DTO на `ConfirmPaymentCommand`. | `CommandBus.execute()` |
| CourseEventsConsumer | Inbound | Kafka-консюмер `course.events`: оновлює локальний знімок ціни курсу (таблиця `course_snapshot`), що усуває синхронну залежність від Catalog Query Service ([SRS-NFR-REL-03](./srs.md#srs-nfr-rel-03)). | Порт `ICoursePriceReader` |
| CommandBus | Application | Mediator (`@nestjs/cqrs`): маршрутизація команд до обробників. | Патерн Mediator |
| CreateOrderHandler | Application | Сценарій створення замовлення: перевірка дубліката, фіксація ціни, збереження замовлення та події в одній транзакції, створення checkout-сесії PSP. | Порти `IUnitOfWork`, `ICoursePriceReader`, `IPaymentGateway` ([SRS-FUN-13](./srs.md#srs-fun-13), [SRS-FUN-15](./srs.md#srs-fun-15), [SRS-FUN-16](./srs.md#srs-fun-16)) |
| ConfirmPaymentHandler | Application | Обробка вебхука PSP: переходи `PENDING / EXPIRED / PAYMENT_FAILED → PAID`, `PENDING → PAYMENT_FAILED`, запис `PaymentConfirmed` в Outbox; повторна доставка ігнорується. Алгоритм — [А3](#263-алгоритм-а3-обробка-вебхука-psp). | Порт `IUnitOfWork` ([SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27)) |
| ExpireOrdersJob | Application | Переведення замовлень `PENDING` старших за 30 хв у `EXPIRED`. | `@nestjs/schedule` ([SRS-FUN-18](./srs.md#srs-fun-18)) |
| Order Aggregate | Domain | Інваріанти та переходи станів; генерує доменні події. Не залежить від NestJS, TypeORM і Kafka. | Чистий TypeScript |
| Ports | Domain | Інтерфейси `IOrderRepository`, `IUnitOfWork`, `IPaymentGateway`, `ICoursePriceReader`. | Dependency Inversion Principle: application-шар залежить від абстракцій, адаптери їх реалізують. |
| TypeOrmUnitOfWork | Outbound | Транзакція `order + outbox` через `QueryRunner` ([SRS-FUN-15](./srs.md#srs-fun-15)). | SQL / TCP 5432 |
| PspPaymentAdapter | Outbound | HTTP-клієнт PSP: timeout 3 с, 2 повтори, `Idempotency-Key`. Викликається після коміту транзакції, щоб мережевий виклик не утримував з'єднання з БД. | HTTPS / REST |
| CoursePriceReader | Outbound | Читання знімка ціни з `course_snapshot`. | SQL / TCP 5432 |
| OutboxRelay | Background Worker | Вибірка неопублікованих записів `SELECT … FOR UPDATE SKIP LOCKED` (безпечно для кількох реплік), публікація, позначка `published_at` ([SRS-FUN-19](./srs.md#srs-fun-19)). | SQL / TCP 5432 |
| KafkaProducerAdapter | Outbound | Продюсер `kafkajs` з `acks=all`, `idempotent=true`, ключ партиції `orderId`. | Kafka protocol / TCP 9092 ([ADR-001](./adr/0001-choice-of-technology.md)) |

### Принципи, дотримані на рівні компонентів

- **Clean Architecture:** залежності спрямовані всередину (Inbound → Application → Domain ← Outbound). Контролери не мають доступу до репозиторіїв.
- **Dependency Inversion (SOLID-D):** обробники отримують порти через DI-контейнер NestJS (`@Inject(ORDER_REPOSITORY)`); адаптери TypeORM, PSP та Kafka замінюються в тестах на in-memory реалізації.
- **Single Responsibility (SOLID-S):** публікація подій винесена з обробників у `OutboxRelay`; обробник не знає про Kafka.
- **Request pipeline NestJS:** Guard → Interceptor → Pipe → Controller → Exception Filter.

---

## 2.3. Документування архітектурних рішень (Architecture Decision Records)

| ID | Рішення | Статус | Пов'язані вимоги |
| :--- | :--- | :--- | :--- |
| [ADR-001](./adr/0001-choice-of-technology.md) | Вибір брокера доменних подій — Apache Kafka замість RabbitMQ | Approved | [SRS-FUN-10](./srs.md#srs-fun-10), [SRS-FUN-19](./srs.md#srs-fun-19), [SRS-FUN-20](./srs.md#srs-fun-20), [SRS-NFR-REL-01](./srs.md#srs-nfr-rel-01), [SRS-NFR-REL-02](./srs.md#srs-nfr-rel-02) |

---

## 2.4. Проєктування та моделювання баз даних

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

### 2.4.1. identity_db (Identity Service)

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
| `users.version` | int | NOT NULL, DEFAULT 0 | Optimistic locking. |
| `refresh_tokens.token_hash` | char(64) | UNIQUE | SHA-256 токена; відкритий токен не зберігається. |
| `refresh_tokens.family_id` | uuid | NOT NULL, INDEX | Ланцюжок ротації: повторне використання відкликаного токена анулює всю сім'ю ([SRS-FUN-03](./srs.md#srs-fun-03)). |
| `refresh_tokens.expires_at`, `revoked_at` | timestamptz | `revoked_at` NULL | TTL 7 діб ([SRS-NFR-SEC-02](./srs.md#srs-nfr-sec-02)). |

### 2.4.2. course_db (Course Service — Command side)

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
    varchar(512) object_key UK "ключ у MinIO"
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
| `course_assets.object_key` | varchar(512) | UNIQUE | Ключ об'єкта в MinIO ([SRS-FUN-08](./srs.md#srs-fun-08)). |
| `outbox.*` | — | INDEX (`published_at`, `next_attempt_at`) WHERE `published_at` IS NULL | Transactional Outbox; структура ідентична в `order_db`. |

### 2.4.3. order_db (Order Service — Command side)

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
    varchar(255) psp_session_id UK "NULL"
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
    varchar(50) reason "CREATED, PSP_WEBHOOK, TTL, AMOUNT_MISMATCH"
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
| `orders.psp_session_id` | varchar(255) | UNIQUE, NULL | Пошук замовлення у вебхуку ([А3](#263-алгоритм-а3-обробка-вебхука-psp)). |
| `orders.expires_at` | timestamptz | NOT NULL | `created_at` + 30 хв ([SRS-FUN-18](./srs.md#srs-fun-18)). |
| — | — | UNIQUE (`user_id`, `course_id`) WHERE `status` = `'PENDING'` | Частковий індекс: не більше одного активного замовлення на курс ([SRS-FUN-14](./srs.md#srs-fun-14)). |
| `order_status_history` | — | FK → `orders.id` | Аудит-лог переходів станів. |
| `course_snapshot.source_version` | int | NOT NULL | Подія з меншою версією ігнорується (захист від застарілих подій). |
| `psp_webhook_events.event_id` | varchar(255) | PK | Ідемпотентність вебхука PSP. |

### 2.4.4. access_db (Access Service)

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

### 2.4.5. catalog_read_model (Redis 7, Catalog Query Service)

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

### 2.4.6. План індексування

| БД | Індекс | Тип | Запит / вимога |
| :--- | :--- | :--- | :--- |
| identity_db | `UNIQUE (lower(email))` | B-tree (expression) | Логін без урахування регістру |
| identity_db | `refresh_tokens (token_hash)` UNIQUE, `(family_id)` | B-tree | Ротація та відкликання сім'ї токенів |
| course_db | `courses (author_id)`, `(status, published_at)` | B-tree | Список курсів автора; вибірка опублікованих |
| course_db, order_db | `outbox (next_attempt_at) WHERE published_at IS NULL` | B-tree, partial | Вибірка Outbox Relay без сканування опублікованих записів ([А1](#261-алгоритм-а1-outbox-relay)) |
| order_db | `orders (user_id, course_id) WHERE status = 'PENDING'` UNIQUE | B-tree, partial | [SRS-FUN-14](./srs.md#srs-fun-14) |
| order_db | `orders (status, expires_at) WHERE status = 'PENDING'` | B-tree, partial | `ExpireOrdersJob` ([SRS-FUN-18](./srs.md#srs-fun-18)) |
| order_db | `orders (psp_session_id)` UNIQUE | B-tree | Пошук замовлення у вебхуку ([А3](#263-алгоритм-а3-обробка-вебхука-psp)) |
| access_db | `access_grants (user_id, course_id)` UNIQUE | B-tree | Перевірка доступу перед видачею URL ([SRS-FUN-23](./srs.md#srs-fun-23)) |
| access_db | `asset_snapshot (course_id)` | B-tree | Перелік файлів курсу |

GIN та векторні індекси (HNSW) не застосовуються: повнотекстовий і семантичний пошук не входять до вимог SRS, фасетні фільтри обслуговуються Redis.

---

## 2.5. Специфікація міжсервісних контрактів (API)

Контракти розроблено за підходом **API-First**. Деталізовану специфікацію ендпоінтів у форматі OpenAPI 3.0 зафіксовано у файлі [openapi.yaml](./api/openapi.yaml). Специфікація придатна для генерації серверних стабів NestJS і клієнтського SDK для React (`openapi-generator`).

### 2.5.1. Синхронні REST-інтерфейси (Web SPA / PSP → API Gateway → мікросервіс)

| Метод і шлях | Від → До | Авторизація | Успіх | Помилки | Вимоги |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /catalog/courses` | Web SPA → Catalog Query Service | — | 200 | 400, 429, 500 | [SRS-FUN-11](./srs.md#srs-fun-11) |
| `GET /catalog/courses/{courseId}` | Web SPA → Catalog Query Service | — | 200 | 400, 404, 429, 500 | [SRS-FUN-12](./srs.md#srs-fun-12) |
| `POST /orders` | Web SPA → Order Service | JWT, роль `STUDENT`; заголовок `Idempotency-Key` | 201 / 200 (повтор) | 400, 401, 403, 404, 409, 429, 500, 502 | [SRS-FUN-13…16](./srs.md#srs-fun-13) |
| `GET /orders/{orderId}` | Web SPA → Order Service | JWT, власник замовлення | 200 | 400, 401, 403, 404, 500 | [SRS-FUN-13](./srs.md#srs-fun-13) |
| `POST /webhooks/psp` | PSP → Order Service | HMAC-SHA256 (`X-PSP-Signature`, `X-PSP-Timestamp`) | 204 | 400, 401, 404, 500 | [SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27) |
| `GET /access/courses` | Web SPA → Access Service | JWT | 200 | 401, 500 | [SRS-FUN-24](./srs.md#srs-fun-24) |
| `POST /access/courses/{courseId}/assets/{assetId}/download-url` | Web SPA → Access Service | JWT, активний Access Grant | 201 | 400, 401, 403, 404, 429, 500 | [SRS-FUN-23](./srs.md#srs-fun-23) |

### 2.5.2. Проєктні рішення контракту

- Формат помилок — RFC 9457 `application/problem+json` з полями `correlationId` та `errors[]` для валідації полів.
- Гроші — об'єкт `Money { amountMinor: int32, currency: ISO 4217 }`; узгоджено з `*_minor` у БД.
- `POST /orders` ідемпотентний за `Idempotency-Key`: повторний запит повертає 200 із наявним замовленням.
- Пагінація — курсорна (`cursor`, `limit` ≤ 50), без `OFFSET`, що узгоджено з ZSET-індексами Redis.
- `securitySchemes`: `bearerAuth` (JWT RS256) і `pspSignature` (HMAC вебхука). Ендпоінти каталогу публічні (`security: []`).

### 2.5.3. Асинхронні контракти (доменні події Kafka)

| Подія | Топік, ключ | Продюсер → Консюмери | Поля `payload` |
| :--- | :--- | :--- | :--- |
| `CourseUpserted` | `course.events`, `courseId` | Course → Catalog Query, Order, Access | `courseId`, `version`, `title`, `authorId`, `category`, `tags[]`, `priceMinor`, `currency`, `status`, `publishedAt`, `assets[] {assetId, objectKey, contentType}` |
| `OrderCreated` | `order.events`, `orderId` | Order → (аналітика, резерв) | `orderId`, `userId`, `courseId`, `amountMinor`, `currency`, `createdAt` |
| `PaymentConfirmed` | `order.events`, `orderId` | Order → Access | `orderId`, `userId`, `courseId`, `amountMinor`, `currency`, `paidAt` |

Усі події мають конверт `{ eventId: uuid, eventType, occurredAt, correlationId, payload }`; `eventId` збігається з `outbox.id`.

---

## 2.6. Моделювання логіки критичних вузлів

Алгоритми записано за правилами нормоконтролю: присвоювання — `:=`, порівняння — `=`, `≠`, `≤`, `≥`; логічні зв'язки — `AND`, `OR`, `NOT`; елементи колекцій — `Batch[i]`. Блок-схеми: термінатор — овал, процес — прямокутник, рішення — ромб, ввід/вивід — паралелограм.

### 2.6.1. Алгоритм А1. Outbox Relay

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
| Помилка БД | `ROLLBACK`; Kafka могла отримати частину подій — дублікати відсікає Idempotent Consumer ([А2](#262-алгоритм-а2-idempotent-consumer-з-retry-та-dlq)). |
| Нескінченний цикл | Неможливий: `i` зростає до `n ≤ N`, при невдачі цикл переривається. |

### 2.6.2. Алгоритм А2. Idempotent Consumer з Retry та DLQ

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

### 2.6.3. Алгоритм А3. Обробка вебхука PSP

**Призначення.** Підтвердження оплати замовлення ([SRS-FUN-17](./srs.md#srs-fun-17), [SRS-FUN-27](./srs.md#srs-fun-27), [SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05)). Виконується в Order Service (`PspSignatureGuard` + `ConfirmPaymentHandler`). `History(...)` — вставка в `order_status_history`.

1. `Sig := R.headers['X-PSP-Signature']; Ts := R.headers['X-PSP-Timestamp']; Body := R.rawBody`.
2. Якщо `Sig = NULL OR Ts = NULL`, то відповідь 401, кінець.
3. `Expected := HMAC_SHA256(Secret, Ts + '.' + Body)`. Якщо `NOT ConstTimeEqual(Expected, Sig) OR ABS(Now − Ts) > 300`, то відповідь 401, кінець.
4. `E := ParseJson(Body)`. Якщо `E = NULL OR NOT ValidSchema(E)`, то відповідь 400, кінець.
5. `BEGIN; Inserted := INSERT INTO psp_webhook_events(event_id) VALUES (E.eventId) ON CONFLICT DO NOTHING`. Якщо `Inserted = 0`, то `ROLLBACK`, відповідь 204, кінець.
6. `O := SELECT * FROM orders WHERE psp_session_id = E.sessionId FOR UPDATE`. Якщо `O = NULL`, то `ROLLBACK`, відповідь 404, кінець.
7. Якщо `O.status = 'PAID'`, перехід до кроку 11.
8. Якщо `E.type = 'payment.failed'`: якщо `O.status = 'PENDING'`, то `O.status := 'PAYMENT_FAILED'; O.version := O.version + 1; History(O.id, 'PENDING', 'PAYMENT_FAILED')`; перехід до кроку 11.
9. Якщо `E.amount.amountMinor ≠ O.amount_minor OR E.amount.currency ≠ O.currency`, то `History(O.id, O.status, O.status, reason := 'AMOUNT_MISMATCH'); Alert('PAYMENT_MISMATCH', O.id)`; перехід до кроку 11.
10. `From := O.status; O.status := 'PAID'; O.paid_at := Now; O.psp_payment_id := E.paymentId; O.version := O.version + 1; History(O.id, From, 'PAID'); OutboxInsert('PaymentConfirmed', aggregate_id := O.id)`.
11. `CommitOk := COMMIT`. Якщо `CommitOk = TRUE`, то відповідь 204; інакше `ROLLBACK`, відповідь 500 (PSP повторює доставку). Кінець.

```mermaid
graph TD
  S(["Початок: PaymentWebhook.Handle(R)"])
  IO1[/"Вхід: Sig := R.headers['X-PSP-Signature']; Ts := R.headers['X-PSP-Timestamp']; Body := R.rawBody"/]
  D1{"Sig = NULL OR Ts = NULL ?"}
  P1["Expected := HMAC_SHA256(Secret, Ts + '.' + Body)"]
  D2{"NOT ConstTimeEqual(Expected, Sig) OR ABS(Now − Ts) > 300 ?"}
  R401[/"Відповідь := 401 Unauthorized"/]
  P2["E := ParseJson(Body)"]
  D3{"E = NULL OR NOT ValidSchema(E) ?"}
  R400[/"Відповідь := 400 Bad Request"/]
  P3["BEGIN TRANSACTION; Inserted := INSERT INTO psp_webhook_events(event_id) VALUES (E.eventId) ON CONFLICT DO NOTHING"]
  D4{"Inserted = 0 ?"}
  P4["ROLLBACK"]
  R204[/"Відповідь := 204 No Content"/]
  P5["O := SELECT * FROM orders WHERE psp_session_id = E.sessionId FOR UPDATE"]
  D5{"O = NULL ?"}
  R404[/"Відповідь := 404 Not Found"/]
  D6{"O.status = 'PAID' ?"}
  D7{"E.type = 'payment.failed' ?"}
  D8{"O.status = 'PENDING' ?"}
  P6["O.status := 'PAYMENT_FAILED'; O.version := O.version + 1; History(O.id, 'PENDING', 'PAYMENT_FAILED', reason := 'PSP_WEBHOOK')"]
  D9{"E.amount.amountMinor ≠ O.amount_minor OR E.amount.currency ≠ O.currency ?"}
  P7["History(O.id, O.status, O.status, reason := 'AMOUNT_MISMATCH'); Alert('PAYMENT_MISMATCH', O.id)"]
  P8["From := O.status; O.status := 'PAID'; O.paid_at := Now; O.psp_payment_id := E.paymentId; O.version := O.version + 1"]
  P9["History(O.id, From, 'PAID', reason := 'PSP_WEBHOOK'); OutboxInsert('PaymentConfirmed', aggregate_id := O.id)"]
  P10["CommitOk := COMMIT"]
  D10{"CommitOk = TRUE ?"}
  P11["ROLLBACK"]
  R500[/"Відповідь := 500 Internal Server Error"/]
  E(["Кінець"])

  S --> IO1 --> D1
  D1 -- "Так" --> R401
  D1 -- "Ні" --> P1 --> D2
  D2 -- "Так" --> R401
  D2 -- "Ні" --> P2 --> D3
  D3 -- "Так" --> R400
  D3 -- "Ні" --> P3 --> D4
  D4 -- "Так" --> P4 --> R204
  D4 -- "Ні" --> P5 --> D5
  D5 -- "Так" --> P4b["ROLLBACK"] --> R404
  D5 -- "Ні" --> D6
  D6 -- "Так" --> P10
  D6 -- "Ні" --> D7
  D7 -- "Так" --> D8
  D8 -- "Так" --> P6 --> P10
  D8 -- "Ні" --> P10
  D7 -- "Ні" --> D9
  D9 -- "Так" --> P7 --> P10
  D9 -- "Ні" --> P8 --> P9 --> P10
  P10 --> D10
  D10 -- "Так" --> R204
  D10 -- "Ні" --> P11 --> R500
  R401 --> E
  R400 --> E
  R204 --> E
  R404 --> E
  R500 --> E
```

| Крайовий випадок | Поведінка |
| :--- | :--- |
| Підроблений або застарілий запит | 401 до будь-якого звернення до БД. |
| Повторна доставка вебхука | `Inserted = 0` → 204 без змін. |
| Оплата після `EXPIRED` | Замовлення переводиться в `PAID`: гроші списано, доступ має бути виданий. |
| Сума не збігається | Статус не змінюється, запис `AMOUNT_MISMATCH` і алерт для ручного розгляду. |
| Невідомий `sessionId` | 404; PSP повторює доставку за власною політикою. |
| Помилка БД | Транзакція відкочується разом із записом `psp_webhook_events`, тому повторна доставка буде оброблена. |
| Паралельні вебхуки одного замовлення | `SELECT … FOR UPDATE` серіалізує обробку. |

---

## 2.7. Інтеграційний аудит та верифікація цілісності доменів

Проведено наскрізну перевірку узгодженості трьох артефактів: моделі даних ([2.4](#24-проєктування-та-моделювання-баз-даних)), API-контракту ([2.5](#25-специфікація-міжсервісних-контрактів-api), [openapi.yaml](./api/openapi.yaml)) та алгоритмів ([2.6](#26-моделювання-логіки-критичних-вузлів)).

### 2.7.1. Виявлені та усунені розбіжності

| № | Тип | Розбіжність | Виправлення |
| :--- | :--- | :--- | :--- |
| 1 | Logic → Data/API | Алгоритм А3 використовує статус `PAYMENT_FAILED`; ENUM `order_status` і схема `OrderStatus` містили лише `PENDING`, `PAID`, `EXPIRED`. | Додано `PAYMENT_FAILED` у БД та API; додано вимогу [SRS-FUN-27](./srs.md#srs-fun-27), уточнено [SRS-FUN-17](./srs.md#srs-fun-17). |
| 2 | Logic → Data | А3 перевіряє дублікат вебхука в `psp_webhook_events`, таблиці не було в `order_db`. | Додано таблицю `psp_webhook_events`. |
| 3 | API → Data | `POST /orders` приймає `Idempotency-Key`, у таблиці `orders` не було поля для його збереження. | Додано `orders.client_request_id` та `UNIQUE (user_id, client_request_id)`. |
| 4 | API → Data / Architecture | `POST …/download-url` потребує `object_key` файлу, але `access_db` не містила даних про файли, а Access Service не споживав `course.events`. | Додано `asset_snapshot`; Access Service підписано на `course.events` (оновлено [C4 Level 2](#diagram-level2)); `CourseUpserted.assets[]` додано в контракт подій. |
| 5 | API → Data | Чернетка API передавала ціну як `price: number` (float), у БД — `int` у копійках. | Введено схему `Money { amountMinor: int32, currency }`. |
| 6 | Logic → Data | А1 вибирає записи за `next_attempt_at` і змінює `attempts`; у таблиці `outbox` цих полів не було. | Додано `outbox.attempts`, `outbox.next_attempt_at` і частковий індекс. |

### 2.7.2. Матриця перехресної відповідності

| Сутність / атрибут | БД | API | Алгоритм |
| :--- | :--- | :--- | :--- |
| Ідентифікатори | `uuid` | `string, format: uuid` | `E.orderId`, `O.id` |
| Сума та валюта | `amount_minor int`, `currency char(3)` | `Money.amountMinor int32`, `currency ^[A-Z]{3}$` | А3, крок 9 |
| Статус замовлення | ENUM `order_status` (4 значення) | `OrderStatus` (4 значення) | А3, кроки 7–10 |
| Дата й час | `timestamptz` | `string, format: date-time` | `Now`, `paid_at` |
| Ідемпотентність вебхука | `psp_webhook_events.event_id` | `PspWebhookEvent.eventId` | А3, крок 5 |
| Ідемпотентність події | `processed_events.event_id` = `outbox.id` | конверт події `eventId` | А1 → А2, крок 5 |
| Доступ до файлу | `access_grants`, `asset_snapshot` | `download-url`, 403 без доступу | — |

### 2.7.3. Production Readiness Report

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

**Висновок.** Критичних блокерів (showstoppers) не виявлено; специфікації Розділу 2 узгоджені та готові до реалізації в Розділі 3. Залишкові ризики, винесені на етап реалізації: вибір конкретного PSP і перевірка формату його підпису; навантажувальна перевірка `ZINTERSTORE` для комбінованих фільтрів каталогу при 600 RPS ([SRS-NFR-PERF-02](./srs.md#srs-nfr-perf-02)).

---

## 2.8. Матриця трасування «Вимога → Архітектурний елемент»

| Вимога | Контейнер (Level 2) | Компонент (Level 3) | Рішення |
| :--- | :--- | :--- | :--- |
| [SRS-FUN-04](./srs.md#srs-fun-04) | Identity Service, усі сервіси | JwtAuthGuard + RolesGuard | — |
| [SRS-FUN-10](./srs.md#srs-fun-10) | Catalog Query Service, Redis, Kafka | — | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-13](./srs.md#srs-fun-13) | Order Service | CreateOrderHandler, Order Aggregate | — |
| [SRS-FUN-14](./srs.md#srs-fun-14) | Order Service | CreateOrderHandler, GlobalExceptionFilter | — |
| [SRS-FUN-15](./srs.md#srs-fun-15) | Order Service, PostgreSQL | TypeOrmUnitOfWork | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-16](./srs.md#srs-fun-16) | Order Service, PSP | PspPaymentAdapter | — |
| [SRS-FUN-17](./srs.md#srs-fun-17) | Order Service | PaymentWebhookController, PspSignatureGuard, ConfirmPaymentHandler | — |
| [SRS-FUN-18](./srs.md#srs-fun-18) | Order Service | ExpireOrdersJob | — |
| [SRS-FUN-19](./srs.md#srs-fun-19) | Order Service, Kafka | OutboxRelay, KafkaProducerAdapter | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-FUN-22](./srs.md#srs-fun-22) | Access Service, access_db | — | [ADR-001](./adr/0001-choice-of-technology.md) |
| [SRS-NFR-SEC-04](./srs.md#srs-nfr-sec-04) | API Gateway | — | — |
| [SRS-NFR-SEC-05](./srs.md#srs-nfr-sec-05) | Order Service | PspSignatureGuard | — |
| [SRS-NFR-SEC-06](./srs.md#srs-nfr-sec-06) | Усі бекенд-сервіси | ValidationPipe | — |
| [SRS-NFR-OBS-02](./srs.md#srs-nfr-obs-02) | API Gateway, усі сервіси | CorrelationId & Metrics Interceptor | — |
