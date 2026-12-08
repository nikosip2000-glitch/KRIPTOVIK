# Защищённое хранилище индикаторов MT5

## Зачем это нужно
Файлы .ex5 не публикуются в открытой папке сайта. После подтверждения Crypto Pay пользователь получает запись доступа в D1, а API проверяет эту запись и только затем отдаёт файл из закрытого Cloudflare R2 bucket.

## Настройка Cloudflare один раз
1. В Cloudflare открой **R2 Object Storage** и создай bucket с именем `kriptovik-indicators`.
2. Не включай Public Development URL и не подключай публичный домен к bucket.
3. Открой **Workers & Pages → Pages → kriptovik → Settings → Functions → R2 bucket bindings**.
4. Добавь binding:
   - Variable name: `INDICATORS_BUCKET`
   - R2 bucket: `kriptovik-indicators`
5. Сохрани настройки и запусти новый deploy Pages после добавления binding.

## Загрузка файлов
Распакуй пользовательский архив `индикаторы.zip` и загрузи девять файлов в корень bucket. Имена объектов должны совпадать точно:

- `KR_WaveBeast.ex5`
- `KR_PulseRiot.ex5`
- `KR_TrendReaper.ex5`
- `KR_ShadowFlow.ex5`
- `KR_LiquidityGhost.ex5`
- `KR_VoltRage.ex5`
- `KR_ReversalChaos.ex5`
- `KR_BreakoutBeast.ex5`
- `KR_MarketPredator.ex5`

Не создавай публичную ссылку на bucket и не переименовывай файлы.

## Как работает выдача
- Crypto Pay создаёт заказ на конкретный product ID.
- Подписанный webhook подтверждает оплату и добавляет индивидуальный grant в D1.
- Личный кабинет показывает кнопку скачивания только для активного доступа.
- `/api/indicators/<slug>` проверяет сессию, grant и наличие объекта в R2, после чего отдаёт файл как attachment.
- Momentum Master продолжает использовать существующий защищённый маршрут и исходник `MomentumMaster.mq5`.

## Что ещё нужно получить
В архиве находятся девять .ex5. Файла `KR_SniperX.ex5` в нём нет, поэтому SNIPER X не включён в каталог до получения готового файла.
