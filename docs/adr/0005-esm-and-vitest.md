# ADR-005: ECMAScript-модулі та Vitest для монорепозиторію

| Поле | Значення |
| :--- | :--- |
| **Статус** | Approved (Затверджено) |
| **Дата** | 2026-12-18 |
| **Автор** | Журик М. І. |
| **Шаблон** | Michael Nygard, «Documenting Architecture Decisions» |
| **Пов'язані вимоги** | [SRS-NFR-MAINT-01](../srs.md#srs-nfr-maint-01), [SRS-NFR-SEC-08](../srs.md#srs-nfr-sec-08) |
| **Пов'язані рішення** | [ADR-001](./0001-choice-of-technology.md), [ADR-002](./0002-kafka-client-library.md) |

## Context (Контекст)

План реалізації передбачав модулі CommonJS і Jest із `ts-jest`. Під час створення монорепозиторію (фаза 0) з'ясовано:

1. NestJS 12 публікує пакети `@nestjs/*` лише як ECMAScript-модулі (`"type": "module"`). Офіційний шаблон застосунку (`@nestjs/schematics` 12) за замовчуванням створює ESM-проєкт із Vitest.
2. Jest 30 не завантажує ESM-залежності з CommonJS-тестів на Node.js 22 (`require(esm)` у Jest підтримується лише з Node.js 24.9); тести з `@nestjs/common` не запускаються.
3. Пакет `prom-client` позначено застарілим; його перейменовано на `@prometheus-io/client` з тим самим API.

## Alternatives (Розглянуті альтернативи)

### A. CommonJS + Jest, перехід на Node.js 24

- Мінімальні зміни коду.
- Розходиться з шаблоном NestJS 12; залежить від експериментального `require(esm)` у Jest; змінює затверджену версію Node.js LTS.

### B. ESM + Jest (`--experimental-vm-modules`)

- Відповідає формату пакетів NestJS.
- Режим ESM у Jest досі експериментальний; потрібні прапорці Node.js і окрема конфігурація трансформації.

### C. ESM + Vitest

- Збігається з офіційним шаблоном NestJS 12; Vitest підтримує ESM, TypeScript і декоратори (`emitDecoratorMetadata`) без додаткових трансформерів.
- API тестів сумісний з Jest (`describe`, `it`, `expect`; `vi.fn` замість `jest.fn`), тому методики тестування з Розділу 2 не змінюються.

## Decision (Рішення)

Обрано **варіант C**. Усі пакети монорепозиторію мають `"type": "module"`, компілюються з `module: nodenext`, відносні імпорти містять розширення `.js`. Тести виконує Vitest з покриттям `@vitest/coverage-v8`; метрики — `@prometheus-io/client`.

## Consequences (Наслідки)

### Позитивні

- Збіг зі стандартним шаблоном і документацією NestJS 12; оновлення фреймворку не потребуватимуть міграції формату модулів.
- Один інструмент для тестів бекенду і фронтенду (SPA також будується на Vite).
- Інтеграційний тест `src/libs/common/test/http-app.spec.ts` підтвердив роботу DI NestJS, guard-ів і ValidationPipe під Vitest.

### Негативні та ризики

- У відносних імпортах обов'язкове розширення `.js`; помилку виявляє `tsc` на етапі `typecheck`.
- У документації (SRS, таблиця верифікації) інструмент «Jest» замінено на «Vitest»; критерії приймання не змінено.
