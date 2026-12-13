# ADR-002: Клієнтська бібліотека Kafka для Node.js — `@confluentinc/kafka-javascript`

| Поле | Значення |
| :--- | :--- |
| **Статус** | Approved (Затверджено) |
| **Дата** | 2026-12-13 |
| **Автор** | Журик М. І. |
| **Шаблон** | Michael Nygard, «Documenting Architecture Decisions» |
| **Пов'язані вимоги** | [SRS-FUN-19](../srs.md#srs-fun-19), [SRS-FUN-20](../srs.md#srs-fun-20), [SRS-NFR-REL-01](../srs.md#srs-nfr-rel-01), [SRS-NFR-REL-02](../srs.md#srs-nfr-rel-02), [SRS-NFR-SEC-08](../srs.md#srs-nfr-sec-08) |
| **Пов'язані рішення** | [ADR-001](./0001-choice-of-technology.md) |

## Context (Контекст)

[ADR-001](./0001-choice-of-technology.md) обрав Apache Kafka як шину подій. У Розділі 2 як клієнт для продюсерів і консюмерів було вказано `kafkajs`. Перед початком реалізації перевірено стан бібліотек:

1. `kafkajs` не отримує активного розвитку з 2023 року; відкриті помилки та сумісність з новими версіями Kafka не гарантуються. Для проєкту, де вимога [SRS-NFR-SEC-08](../srs.md#srs-nfr-sec-08) зобов'язує контролювати вразливості залежностей, це ризик.
2. Алгоритми [А1](../2_design.md#2331-алгоритм-а1-outbox-relay) і [А2](../2_design.md#2332-алгоритм-а2-idempotent-consumer-з-retry-та-dlq) потребують ідемпотентного продюсера (`acks=all`, `enable.idempotence=true`), ручного коміту offset і стабільної роботи consumer group.

## Alternatives (Розглянуті альтернативи)

### A. `kafkajs`

- Чистий JavaScript, простий API, широко описаний у прикладах NestJS.
- Не розвивається; ризик невиправлених вразливостей і несумісності.

### B. `@confluentinc/kafka-javascript`

- Офіційний клієнт Confluent на основі `librdkafka`; має промісний API, сумісний з KafkaJS (міграція — зміна імпорту та обгортка конфігурації в блок `kafkaJS`).
- Регулярні релізи, готові бінарні збірки для Linux (glibc і musl) та Windows.
- Нативна залежність: збірка Docker-образу потребує сумісної libc.

### C. `node-rdkafka`

- Також на основі `librdkafka`, але має callback-API, і його розвиток перейшов у варіант B.

## Decision (Рішення)

Обрано **`@confluentinc/kafka-javascript`** через KafkaJS-сумісний API (`require('@confluentinc/kafka-javascript').KafkaJS`). Клієнт інкапсульовано в бібліотеці `src/libs/kafka`, тож мікросервіси залежать лише від портів `IEventPublisher` і `IEventConsumer`.

## Consequences (Наслідки)

### Позитивні

- Підтримуваний клієнт з ідемпотентним продюсером і коректною роботою consumer group.
- Код алгоритмів А1–А2 майже не відрізняється від варіанта з `kafkajs`.

### Негативні та ризики

- Нативний модуль: образи сервісів будуються на `node:<LTS>-alpine` з перевіркою наявності musl-збірки; у разі проблем — базовий образ `node:<LTS>-slim`.
- Частина параметрів KafkaJS має інші назви або значення за замовчуванням; відмінності фіксуються в `src/libs/kafka/README.md`.
