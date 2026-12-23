# Задачи для YouTrack (проект DIP)

Готовые тексты для копирования в YouTrack. Поля соответствуют п. 2.5.2 методических указаний: результат, описание,
исполнитель, приоритет, срок, критерий готовности, доказательство выполнения, статус.

> **Важно.** Укажите в «Исполнителе» того, кто реально делает и защищает эту часть. Методичка (п. 3.2, 4.1.8) требует, чтобы
> автор мог объяснить любой фрагмент кода и чтобы вклад каждого участника был подтверждён историей коммитов и задачами.
> Сроки ниже — предложение для этапа «оценка готовности» (декабрь–январь); поправьте под ваш календарь.

---

## Основная задача

**Summary:** `DIP-6: Backend core (NestJS + PostgreSQL) и интеграция с интерфейсом — этап оценки готовности`

| Поле | Значение |
|---|---|
| Type | Task (Epic, если в проекте принято группировать подзадачи) |
| Priority | Critical |
| Assignee | Tynbayev Maden (backend); подзадачи распределяются по таблице ниже |
| Due date | 2026-12-20 (демо промежуточной версии: до начала января) |
| State | In Progress |
| Subsystem | Backend / Frontend / QA / DevOps |

**Description:**

```markdown
## Результат
Работающая промежуточная версия платформы TutorGo.kz: REST API на NestJS + PostgreSQL и веб-интерфейс, в которых
реализован основной пользовательский сценарий «поиск репетитора → заявка на занятие → подтверждение репетитором →
sandbox-оплата → проведение занятия → отзыв», а также кабинет репетитора (профиль, предметы, расписание, документы)
и административная проверка документов.

## Контекст
Этап предзащиты «Оценка готовности ДП/ДР» (декабрь–январь), Таблица 4.1 методических указаний: основная структура системы
по утверждённой архитектуре; FR/NFR сформулированы и зафиксированы; схемы проектирования; реализованы основные
пользовательские сценарии и API; демонстрация промежуточной версии.
Требования: docs/06-requirements.md (FR-01…FR-18, NFR-01…NFR-10). Архитектура: docs/07-architecture.md, docs/diagrams/.

## Объём (Must из FR)
FR-01…FR-12, FR-18; Should: FR-13…FR-17. Вне объёма: FR-19 (Could), реальные платежи, нативные мобильные приложения.

## Ключевые технические решения (для защиты)
- Защита от двойного бронирования на уровне БД: exclusion constraint по tstzrange (btree_gist) — ADR-0002.
- Идемпотентность запроса брони (clientRequestKey) и вебхука оплаты (provider_event_id).
- Webhook платёжного провайдера: HMAC-SHA256 по сырому телу, дедупликация, сверка суммы, «поздняя оплата» → reconciliation.
- Жизненный цикл брони: pending → (accept) → оплата → confirmed → completed; таймауты 24 ч / 15 мин.
- Доступ к документам только владельцу и администратору; тип файла по magic bytes.

## Критерии готовности (Definition of Done)
- [ ] Все подзадачи закрыты, каждая со ссылкой на PR/коммиты.
- [ ] CI (lint, typecheck, тесты, build) зелёный в GitHub Actions.
- [ ] `npm run test:cov` в backend: все тесты проходят, покрытие booking/payment сервисов ≥ 70 % (NFR-09).
- [ ] Тест гонок P-02 проходит 20 раз подряд (`P02_REPEATS=20 npm run test:e2e`).
- [ ] P-01: p95 поиска ≤ 500 мс на 1000 репетиторов / 10 000 броней — результат на машине команды в docs/evidence/.
- [ ] `docker compose up --build` поднимает БД + API + frontend на чистой машине (D-01).
- [ ] Ручной прогон основного сценария в браузере по чек-листу, зафиксирован в docs/evidence/ (скриншоты/видео).
- [ ] README и docs/13-implementation-status.md актуальны; ограничения описаны честно.

## Доказательства выполнения
PR-ы и история коммитов каждого участника; отчёт CI; docs/13-implementation-status.md; docs/evidence/p01-result.json;
скриншоты/запись демо; тег релиза `pre-defense-2`.

## Риски
Docker-файлы и UI ещё не проверены на реальной машине команды; P-01 измерен на слабой sandbox-машине (перемерить).
```

---

## Подзадачи

> Для каждой: Type = Subtask, Parent = DIP-6, State = Open (или Done, если уже принято ревью). Поля Priority / Due / Assignee — в таблице.

| Summary | Priority | Due | Assignee (предложение) |
|---|---|---|---|
| DIP-6.1 Схема БД и миграции (PostgreSQL) | Critical | 12-08 | Tynbayev Maden |
| DIP-6.2 Аутентификация, роли, сессии (FR-01…03) | Critical | 12-10 | Tynbayev Maden |
| DIP-6.3 Профиль репетитора, предметы, расписание, поиск (FR-04,05,07,08) | Critical | 12-12 | Tynbayev Maden |
| DIP-6.4 Бронирование и жизненный цикл (FR-09,10) | Critical | 12-14 | Tynbayev Maden |
| DIP-6.5 Sandbox-оплата и вебхук (FR-11) | Critical | 12-15 | Tynbayev Maden |
| DIP-6.6 Документы, отзывы, избранное, сообщения, уведомления, выплаты, админка (FR-06,12–17) | High | 12-17 | Tynbayev Maden |
| DIP-6.7 Интеграция frontend с API (вход, каталог, профиль, заявка, кабинеты) | Critical | 12-17 | Muratov Zhakhangir |
| DIP-6.8 Автотесты: unit, интеграционные, гонки P-02, нагрузка P-01 | Critical | 12-18 | Savzikhanov Ildar |
| DIP-6.9 Docker Compose, CI, проверка развёртывания D-01 | High | 12-19 | Savzikhanov Ildar |
| DIP-6.10 Документация: диаграммы ER/Sequence/State/Deployment, API, ADR-0002, статус | High | 12-19 | Savzikhanov Ildar |

### DIP-6.1 Схема БД и миграции
```markdown
**Результат:** файл backend/src/db/migrations/001_init.sql + раннер миграций; ER-диаграмма docs/diagrams/er-diagram.md.
**Описание:** таблицы users, refresh_sessions, tutor_profiles, subjects, tutor_subjects, tutor_documents, tutor_availability,
tutor_time_off, bookings, payments, payment_events, reconciliation_items, payouts, reviews, favorites, notifications,
messages, audit_log. Ограничения: exclusion constraint на пересечение броней, UNIQUE(student_id, client_request_key),
частичный UNIQUE «один успешный платёж на бронь», UNIQUE(booking_id) для отзыва и выплаты.
**Критерий готовности:** `npm run migrate` на пустой БД проходит; повторный запуск ничего не меняет; ER-диаграмма совпадает со схемой.
**Доказательство:** PR, вывод миграции, тест P-02.
```

### DIP-6.2 Аутентификация, роли, сессии
```markdown
**Результат:** модуль auth (register, login, refresh, logout, me), JwtAuthGuard, RolesGuard.
**Описание:** bcrypt-хэши; access-токен 15 мин; refresh-токены одноразовые (ротация), в БД только SHA-256; публичная регистрация
только student/tutor; деактивированный пользователь теряет доступ сразу (проверка в БД на каждом запросе).
**Критерий готовности:** тесты T-01, T-02, T-03, T-17, S-01, S-02 проходят.
**Доказательство:** отчёт jest, PR.
```

### DIP-6.3 Профиль, предметы, расписание, поиск
```markdown
**Результат:** эндпоинты /tutor/me/*, /subjects, /tutors, /tutors/:id, /tutors/:id/slots.
**Описание:** генерация слотов в часовом поясе репетитора с учётом окон, выходных и активных броней; поиск со всеми фильтрами
сразу, детерминированная сортировка и пагинация; ссылка на онлайн-комнату скрыта из публичного профиля.
**Критерий готовности:** T-04, T-05, T-07, T-08 и unit-тесты slots.spec.ts проходят.
```

### DIP-6.4 Бронирование и жизненный цикл
```markdown
**Результат:** модуль bookings (create, list, get, accept, decline, cancel, complete) + фоновая задача освобождения просроченных броней.
**Описание:** заявка закрепляет слот на срок ответа репетитора (24 ч); accept не подтверждает бронь, а даёт 15 минут на оплату;
отмена подтверждённой брони переводит платёж в refund_pending; завершение создаёт ровно одну выплату.
**Критерий готовности:** T-09, T-10, T-12, T-16 и P-02 (20 повторений) проходят.
```

### DIP-6.5 Sandbox-оплата и вебхук
```markdown
**Результат:** /payments/checkout, /payments/:id/sandbox-pay, /payments/webhook.
**Описание:** подпись HMAC-SHA256 по сырому телу; дедупликация по eventId в одной транзакции с эффектом; блокировки в порядке
booking → payment; несовпадение суммы и «поздняя оплата» не подтверждают бронь, а попадают в reconciliation.
**Критерий готовности:** T-11 и гонки «50 одинаковых колбэков» / «оплата против отмены» проходят.
```

### DIP-6.6 Документы, отзывы, избранное, сообщения, уведомления, выплаты, админка
```markdown
**Результат:** модули documents, notifications, admin; эндпоинты reviews/favorites/messages.
**Описание:** загрузка PDF/JPEG/PNG до 10 МБ с проверкой по magic bytes, случайные имена объектов, скачивание только владельцем/админом;
решение админа (отказ — с причиной) пересчитывает бейдж «проверен»; аудит действий; скрытие отзыва пересчитывает рейтинг.
**Критерий готовности:** T-06, T-12…T-17, S-03 проходят.
```

### DIP-6.7 Интеграция frontend с API
```markdown
**Результат:** tutor-platform/src: api.ts (клиент + обновление токена), AuthPage, Account (кабинеты student/tutor/admin),
каталог, профиль и бронирование на реальных данных; убраны выдуманные цифры и «примерные» репетиторы с лендинга.
**Описание:** idempotency key генерируется один раз на форму; ошибки API показываются пользователю; роли видят только свои разделы.
**Критерий готовности:** lint и build проходят; ручной прогон сценария в браузере записан (скриншоты/видео); проверка на 360 px и ≥1280 px (NFR-06).
```

### DIP-6.8 Автотесты
```markdown
**Результат:** 26 unit + 28 интеграционных тестов (backend/test, backend/src/**/*.spec.ts), скрипт нагрузки tools/p01-load.ts.
**Критерий готовности:** `npm run test:cov` зелёный, покрытие сервисов ≥ 70 %; P-01 перемерен на машине команды, JSON приложен.
```

### DIP-6.9 Docker Compose, CI, развёртывание
```markdown
**Результат:** docker-compose.yml, Dockerfile (backend, frontend/nginx), .github/workflows/ci.yml.
**Критерий готовности:** на чистой машине `docker compose up --build` поднимает web :8080 и api :3000; CI зелёный; исправления по итогам первого запуска закоммичены.
**Примечание:** файлы написаны, но не запускались в среде автора — первый запуск обязателен.
```

### DIP-6.10 Документация
```markdown
**Результат:** docs/diagrams/* (ER, Sequence, State, Deployment), docs/13-implementation-status.md, docs/14-api-reference.md,
docs/adr/0002, обновлённый README, журнал использования ИИ (docs/16-ai-usage-log.md).
**Критерий готовности:** документы соответствуют коду; ограничения и непроверенные места описаны явно.
```

---

## Рекомендуемая последовательность коммитов

Методичка (п. 4.1.4) считает единичную крупную загрузку перед защитой основанием для недопуска. Не коммитьте всё одним
коммитом: создайте ветки `DIP-6.x-…`, коммитьте по частям от имени каждого участника и оформляйте PR со ссылкой на задачу.

1. `DIP-6.1: add PostgreSQL schema and migration runner` — `backend/src/db/**`
2. `DIP-6.2: add authentication, sessions and RBAC` — `backend/src/auth/**`, `common/**`
3. `DIP-6.3: tutor profiles, availability, slots and search` — `backend/src/tutors/**`
4. `DIP-6.4: booking lifecycle with overlap protection` — `backend/src/bookings/**`
5. `DIP-6.5: sandbox payments with signed webhook` — `backend/src/payments/**`
6. `DIP-6.6: documents, notifications, admin` — `backend/src/documents|notifications|admin/**`
7. `DIP-6.8: unit, integration and race tests` — `backend/test/**`, `*.spec.ts`, `tools/p01-load.ts`
8. `DIP-6.7: connect frontend to the API` — `tutor-platform/src/**`
9. `DIP-6.9: docker compose and CI` — `docker-compose.yml`, `Dockerfile*`, `.github/**`
10. `DIP-6.10: diagrams, ADR-0002, API reference, status` — `docs/**`, `README.md`
