KRIPTOVIK — САЙТ С РЕГИСТРАЦИЕЙ И ВХОДОМ ПО ЛОГИНУ И ПАРОЛЮ

АРХИВ ПОДГОТОВЛЕН ДЛЯ ЗАГРУЗКИ В КОРЕНЬ GitHub-РЕПОЗИТОРИЯ.
Внутри ZIP нет дополнительной внешней папки KRIPTOVIK: index.html и functions/ лежат на верхнем уровне.

1. GitHub
- Распакуйте архив на компьютере.
- Загрузите ВСЁ содержимое распакованной папки в корень репозитория nikosip2000-glitch/KRIPTOVIK.
- Не загружайте сам ZIP и не создавайте дополнительную папку KRIPTOVIK.
- Сделайте Commit/push в ветку, подключённую к Cloudflare Pages.

2. Cloudflare Pages
Проект: kriptovik-site (если это имя вашего Pages-проекта).
Settings → Builds & deployments:
- Production branch: main
- Root directory: `KRIPTOVIK` (все файлы сайта и папка `functions/` находятся внутри этой папки в репозитории)
- Build command: пусто / None
- Build output directory: `.`

3. D1
В Pages → Settings → Functions → D1 database bindings (или Bindings):
- Variable name: DB (именно DB, заглавными буквами)
- Database: kriptovik-db
Сохраните настройку и запустите новое Production deployment.

4. Схема базы
Если таблицы kv_users и kv_sessions УЖЕ созданы миграцией 0001_auth.sql, повторно выполнять SQL не нужно.
Если ещё не созданы: откройте D1 → kriptovik-db → Console и выполните содержимое migrations/0001_auth.sql один раз.
Скрипт создаёт только kv_users и kv_sessions, старые таблицы не удаляет.

5. Проверка после успешного deployment
Откройте:
https://kriptovik-site.pages.dev/api/auth/health
Ожидаемый ответ:
{"ok":true,"api":"online","database":"connected","schema":"ready"}
Если database=not_connected — проверьте D1 binding с именем DB.
Если schema=not_ready — примените migrations/0001_auth.sql.
Если вместо JSON приходит HTML/404 — проверьте, что functions/ находится в корне проекта и Root directory пустой, затем сделайте новое deployment.

6. Регистрация и вход
Откройте https://kriptovik-site.pages.dev/login/
Регистрация: логин 3–24 символа (латиница, цифры, точка, дефис, подчёркивание), пароль 8–128 символов.
После регистрации пользователь автоматически получает сессию и переходит в /cabinet/.
При следующем входе используйте тот же логин и пароль.

Безопасность:
- Пароли хранятся как PBKDF2-SHA256-хеш с уникальной солью, не в открытом виде.
- Сессия хранится в D1 в виде SHA-256-хеша случайного токена.
- Cookie: HttpOnly, Secure, SameSite=Lax.
- Роль пользователя назначается сервером; регистрация всегда создаёт роль user.

ОГРАНИЧЕНИЯ ЭТОГО ЭТАПА:
- Регистрация/вход работают без электронной почты.
- Восстановление пароля, полноценная админ-панель, интеграция OnFin и криптооплата в этот этап не включены.
- Для реальной работы Pages Functions нужен Cloudflare Pages с привязанной D1; простое открытие HTML-файла локально не запускает API.
