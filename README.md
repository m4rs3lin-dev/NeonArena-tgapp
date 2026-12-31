# Neon Arena

Telegram Mini App для рейтинговых матчей 1 на 1: шахматы, русские шашки, подкидной дурак и «21». Только игра и рейтинг — ставок и платных фишек нет.

## Стек этой сборки

Приложение собрано как единый deployable-модуль на **Next.js App Router, React, TypeScript, Drizzle ORM и PostgreSQL**. Это соответствует окружению проекта: UI и API обслуживаются одним доменом, игровые команды и состояние обрабатываются серверными Route Handlers, а клиент получает обновления по короткому polling-запросу. Для chess.js используется серверный движок легальных ходов; колода перемешивается криптографическим генератором Node.js. Telegram-бот написан на grammY и запускается отдельным Docker-сервисом. Схема БД применяется через Drizzle Kit.

## Локальный запуск

Требуются Node.js 22+, npm и PostgreSQL 16+.

```bash
cp .env.example .env
npm ci
```

Если PostgreSQL ещё не запущен локально, поднимите его через Compose (переменная `POSTGRES_PASSWORD` задана в `.env`):

```bash
docker compose up -d db
```

Создайте/обновите таблицы и запустите интерфейс:

```bash
npx drizzle-kit push
npm run dev
```

Откройте `http://localhost:3000`. В локальном `.env` уже предусмотрен режим разработки без Telegram: `ENABLE_DEV_AUTH=true` и `NEXT_PUBLIC_ENABLE_DEV_AUTH=true`. Нажмите «Локальный вход». Для второго тестового игрока откройте `http://localhost:3000/?dev=pilot-two` в отдельном браузере. Сервер выдаёт ему отдельный подписанный HttpOnly cookie. **В production local auth запрещён проверкой `NODE_ENV`, даже если кто-либо случайно выставил флаг.** Docker-образ также собирается с `NEXT_PUBLIC_ENABLE_DEV_AUTH=false`.

Запустите unit-тесты правил и безопасности:

```bash
npx tsx --test src/tests/core.test.ts
```

## Telegram Mini App и бот

1. Создайте бота через `@BotFather`, включите Mini App и задайте короткое имя приложения, совпадающее с `TELEGRAM_WEBAPP_SHORT_NAME`.
2. Задайте `BOT_TOKEN`, `BOT_USERNAME` и `APP_URL` в `.env`. URL Mini App должен быть публичным HTTPS-адресом.
3. В BotFather установите `APP_URL` как адрес главного Web App. Пользовательская кнопка `/start` открывает Mini App; параметр `match_<code>` переносит приглашение.
4. Запустите Next.js и бота:

```bash
npm run dev
npx tsx src/bot.ts
```

Для тестирования Telegram локальный HTTP-адрес можно открыть наружу HTTPS-туннелем и использовать его в `APP_URL`.

### Авторизация и приватность

Клиент передаёт **только исходную строку** `Telegram.WebApp.initData`; `initDataUnsafe` не используется для определения личности. Сервер строит Telegram `data_check_string`, считает HMAC-SHA256 с ключом `WebAppData`, сравнивает подпись в constant time, отвергает повторяющиеся поля и проверяет `auth_date` (не старше 1 часа, допуск будущего времени 30 секунд). После проверки выдаётся подписанная HttpOnly/SameSite cookie-сессия. `BOT_TOKEN` читается только сервером из окружения.

Сервер — источник истины: chess.js проверяет каждый шахматный ход, проверки шашек/карт, результаты и часы выполняются в API. В API-снимке дурака сопернику передаётся только число карт в руке; для «21» рука соперника скрыта до окончания раздачи. Колода и её порядок никогда не сериализуются в ответ. Изменения рейтинга двух игроков и статус завершения фиксируются одной транзакцией с блокировкой строки партии.

## Игры и рейтинги

- **Шахматы:** chess.js, FEN/PGN, рокировка, en passant, превращение, пат, мат и ничьи; контроли 3+2, 5+0, 10+0.
- **Русские шашки:** обязательное максимальное взятие, простые шашки бьют в обе стороны, дальнобойные дамки, превращение во время цепочки, снятие побитых шашек после окончания хода, трёхкратное повторение и no-progress draw.
- **Подкидной дурак:** криптографически перемешанные 36 карт, первый отбой ограничен пятью картами, далее до шести и по числу шашек защищающегося; козыри, отбивание и добор по очереди.
- **21:** значения В=2, Д=3, К=4, Т=11; две колоды из 36 карт, скрытая рука соперника до конца каждой из пяти раздач, ничья и мгновенная победа при двух тузах.
- В каждом рейтинговом режиме отдельная шкала ELO на игру: старт 1000, формула `E = 1/(1 + 10^((Ropp−R)/400))`, K=40 первые 30 игр, затем K=20. Режим тренировки с ботом ELO не меняет.
- Матчмейкер начинает с узкого рейтингового диапазона и увеличивает его во время ожидания. Игра с другом создаёт ссылку-приглашение `startapp`.
- После потери соединения даётся 60 секунд на возвращение; сервер фиксирует поражение опоздавшего.

## Деплой: Docker Compose + Caddy

Подготовьте публичную DNS A/AAAA-запись домена, указывающую на сервер, и заполните production-переменные в `.env`:

```dotenv
BOT_TOKEN=...                    # токен BotFather, не публиковать
BOT_USERNAME=your_bot_username
SESSION_SECRET=<длинное случайное значение>
APP_URL=https://arena.example.com
DOMAIN=arena.example.com
TELEGRAM_WEBAPP_SHORT_NAME=arena
POSTGRES_PASSWORD=<сильный пароль>
```

`docker-compose.yml` поднимает PostgreSQL, разовый сервис `migrate` (`drizzle-kit push`), Next.js, grammY-бота и Caddy. Caddy получает сертификат и обслуживает HTTPS; API и UI проксируются на один домен.

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app bot caddy
```

Для обновления приложения повторите `docker compose up -d --build`. Секреты храните в `.env`/secret manager и не добавляйте его в Git. Для резервного копирования используйте регулярные дампы named volume PostgreSQL.

## API для Mini App

- `POST /api/auth` — обмен валидного Telegram initData на cookie; локальный user допускается только в development.
- `GET /api/session`, `GET|PUT /api/preferences`, `GET /api/profile`.
- `GET /api/leaderboard?game=chess`, `GET /api/history?game=durak`.
- `POST /api/matches` — ranked/friend/training или вход по `inviteCode`.
- `GET /api/matches`, `GET /api/matches/:id`, `POST /api/matches/:id/action`, `DELETE /api/matches?id=:id`.
- `GET /api/health` — health check PostgreSQL.

## Настройки

Тема, пользовательский HEX-цвет, яркость свечения, набор фигур, фон/скин доски, рубашка карт, звук, вибрация и анимации валидируются сервером, сохраняются в `arena_preferences` и отображаются CSS-переменными `--neon`, `--neon-rgb`, `--glow-level` с учётом safe area мобильного клиента.
