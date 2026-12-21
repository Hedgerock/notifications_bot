# Power Outage Notifications Bot

A Telegram bot that monitors scheduled power-outage data and sends timely notifications for user-selected queues.

The project combines web scraping, scheduled processing, a Redis-backed job queue, PostgreSQL persistence, and Telegram delivery. It was built as an independent backend engineering project focused on asynchronous workflows and maintainable service boundaries.

## Features

- Subscribe to one or more outage queues
- Configure the notification lead time
- Receive scheduled Telegram alerts before an outage window
- Request current and next-day schedules through bot commands
- Manage subscriptions, muted status, and queue selections
- Send notifications to private chats and Telegram groups
- Periodically refresh source data with Puppeteer
- Prevent duplicate notifications with Redis keys and TTLs
- Process delivery jobs asynchronously with Bull and Redis
- Apply queue rate limiting to control outgoing message throughput
- Stream schedule updates to the web interface through Server-Sent Events
- View all queues in a responsive browser table, hide or restore columns, and follow live updates with a fixed header and footer
- Protect administrative lifecycle endpoints with JWT authentication

## Architecture

```text
             Configured schedule source
                      │
                      ▼
          Puppeteer scraper (every 5 min)
                      │
                      ▼
              Redis cache / state
                      │
                      ▼
        Scheduler (evaluates queues every minute)
                      │
                      ▼
             Bull queue with rate limit
                      │
                      ▼
            Notification worker process
                      │
                      ▼
                 Telegram Bot API
```

PostgreSQL stores users, groups, subscriptions,
notification preferences, and queue assignments.

## Tech Stack

| Area                 | Technologies           |
|----------------------|------------------------|
| Runtime              | Node.js 20, ES Modules |
| API                  | Express 5              |
| Telegram integration | node-telegram-bot-api  |
| Background jobs      | Bull 4                 |
| Data persistence     | PostgreSQL 15          |
| Database migrations  | Flyway                 |
| Data collection      | Puppeteer              |
| Authentication       | JSON Web Tokens        |
| Real-time updates    | Server-Sent Events     |
| Testing              | Jest                   |
| Infrastructure       | Docker                 |


## How It Works
1. The scraper retrieves the current and next-day outage schedule from a configurable source.
2. Parsed data is cached in Redis to reduce unnecessary browser sessions and repeated processing.
3. Users select the queues they want to monitor and configure a notification lead time.
4. A scheduler checks upcoming schedule windows every minute.
5. Matching notifications are added to a Bull queue.
6. A worker sends Telegram messages while Redis prevents the same notification from being delivered twice.
7. PostgreSQL persists users, groups, subscriptions, queue selections, and notification preferences.
   
## Project Structure
```text
.
├── server/
│   ├── controller/        # HTTP request handlers
│   ├── service/           # Business logic and data access boundaries
│   ├── workers/           # Scheduled background tasks
│   ├── queues/            # Bull queue processing
│   ├── utils/             # Telegram, scraping, and formatting helpers
│   ├── db/                # Sequelize entities and schemas
│   └── tests/             # Jest tests
├── migrations/            # Flyway SQL migrations
├── scripts/               # Administrative helper scripts
└── docker-compose.yaml    # Application infrastructure
```

## Running Locally

### Prerequisites
- Docker and Docker Compose
- A Telegram bot token from @BotFather
- A schedule source and matching CSS selectors for the scraper
  
### Environment Configuration
Create a .env file in the repository root:
```text
SERVER_PORT=3000

POSTGRES_HOST=db
POSTGRES_PORT=5432
POSTGRES_USER=notifications_user
POSTGRES_PASSWORD=change_me
POSTGRES_DATABASE=notifications
DATABASE_PORT=5432

REDIS_URL=redis://redis:6379
REDIS_PORT=6379

TELEGRAM_TOKEN=your_telegram_bot_token

ADMIN_USER=admin
ADMIN_PASS=change_me
JWT_SECRET=change_me_to_a_long_random_secret

WEBSITE_URL=https://your-schedule-source.example
SELECTOR_FOR_WAIT=.schedule-container
SELECTOR_TO_WORK=.schedule-row
BUTTON_FOR_TOMORROW_SCHEDULE=.tomorrow-button

STATUS_ENABLE=status-enabled
STATUS_PROBABLY=status-probably
STATUS_POSSIBLE_OUTAGE=item-possible-outage
STATUS_OFF=status-off
STATUS_SURE_OFF=status-sure-off

QUEUE_LIMIT_MAX=10
QUEUE_LIMIT_DURATION=1000
```

The `STATUS_*` values are individual HTML class names without a leading dot. The scraper selector settings remain CSS selectors.
`STATUS_POSSIBLE_OUTAGE` is optional and defaults to `item-possible-outage`; `text-muted` is a decorative class. Possible outages use a separate yellow status and receive advance reminders.

Never commit real tokens, passwords, or secrets.

## Start the Application
Container builds pin pnpm 10.33.0 and use an explicit dependency build policy.
```bash
docker compose up --build
```

The stack starts:
- Node.js / Express server
- PostgreSQL
- Redis
- Flyway migrations
  
To stop the stack:
```bash
docker compose down
```
Tests
```bash
cd server
pnpm install
pnpm test
```

The `pnpm test` command starts isolated PostgreSQL and Redis containers defined in `docker-compose.test.yaml`, runs Jest, and removes the test containers afterwards.

Unit tests can run independently of Docker:
```bash
pnpm run test:unit
```

Internal development documentation, scraper contracts, and the stabilization roadmap are available in [docs/README.md](docs/README.md) (Russian).

The browser schedule starts with all queues selected on the first visit and remembers queue choices in local storage, including an empty selection. SSE updates keep unchanged table nodes and preserve the current scroll position. Row hover helps follow a time slot while the current interval keeps its own highlight. Browser regression checks run with `pnpm run test:page`: they use `PUPPETEER_EXECUTABLE_PATH`, the cached Puppeteer browser, or installed Chrome, in that order. See the [browser schedule guide](docs/browser-schedule.md) (Russian).

## Code Style

From `server/`, `pnpm run style:fix` formats code and fixes import order,
control-flow blocks, and statement spacing. `pnpm run check` checks Prettier
formatting, ESLint rules, and unit tests.
Tooling requires Node.js 20.19+, 22.13+, or 24+; the project remains JavaScript.
See [code style and editor setup](docs/code-style.md) (Russian).

## Engineering Focus
This project demonstrates practical work with:
- asynchronous background processing;
- queue-based notification delivery;
- Redis caching, rate limiting, and idempotency;
- PostgreSQL relational data modelling;
- Telegram Bot API integration;
- periodic web scraping with Puppeteer;
- Dockerized local infrastructure;
- service-layer separation and testable application structure.
  
## Author
Dmytro Vasyliev — Java / Full-stack Developer
- GitHub: [Hedgerock](https://github.com/Hedgerock)
- LinkedIn: [dmitro-vasyliev-215334236](https://www.linkedin.com/in/dmitro-vasyliev-215334236/)
- Telegram: [@Hedgerock](https://t.me/Hedgerock)
