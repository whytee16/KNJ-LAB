# GAME / LAB TEMPLATE — KNJ LAB

Все лаборатории (физика, геометрия 2D/3D) и мини-игры строятся на одном шаблоне из `packages/ui/src/game` (импорт `@knj/ui/game`). Разная механика — допустима, разный визуальный стиль — нет.

## 1. Компоненты

| Компонент                    | Назначение                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| `GameLayout`                 | каркас: header / workspace / side panel (desktop) или bottom sheet (mobile)            |
| `GameHeader`                 | название, предмет, тема, уровень, выход                                                |
| `GameInstructions`           | цель, шаги, допущения модели (явно)                                                    |
| `GameWorkspace`              | область симуляции (Canvas / SVG / three.js), ресайз, полноэкранный режим               |
| `GameControls`               | параметры: слайдер + числовое поле + единица, кнопки «Запуск / Пауза / Сброс»          |
| `GameReadouts`               | показания приборов и вычисленные величины (с единицами)                                |
| `GameChart`                  | график зависимости (собственный SVG, [ADR-0008](docs/adr/0008-labs-models-in-code.md)) |
| `GameHints`                  | подсказки по запросу                                                                   |
| `GameTasks`                  | вопросы по результату эксперимента: шаблоны задач из `lab_tasks`, проверка на сервере  |
| `GameFeedback`               | результат проверки (статусные токены + иконка + текст)                                 |
| `GameProgress` / `GameScore` | прогресс по вопросам, XP                                                               |
| `GameResults`                | итог, объяснение закономерности, переход к теме/следующему заданию                     |
| `GameNavigation`             | назад к теме, следующая лаборатория                                                    |

## 2. Контракт модели

Каждая лаборатория — пара «чистая модель + представление»:

```ts
// packages/physics/src/ohm.ts (этап 5b; эталон — packages/physics/src/uniform-motion.ts)
export const ohmLab: LabModel<{ U: number; R: number }, { I: number; P: number }> = {
  params: {
    U: { min: 0, max: 24, step: 0.5, unit: 'V' },
    R: { min: 1, max: 100, step: 1, unit: 'Ω' },
  },
  compute: ({ U, R }) => ({ I: U / R, P: (U * U) / R }),
  assumptions: ['labs.ohm.assumption.idealWires', 'labs.ohm.assumption.constantR'],
};
```

- `compute` — детерминированная, покрыта unit-тестами против аналитических значений.
- Динамика (движение, маятник) — фиксированный шаг, время модели отделено от FPS.
- Представление не содержит физики/геометрии — только отрисовку.

## 3. Правила

1. Параметры меняются слайдером **и** вводом числа; значение валидируется по диапазону.
2. Всегда видны единицы СИ.
3. «Сброс» возвращает `default_params`.
4. Mobile: workspace сверху (≥ 50 % высоты), контролы в bottom sheet; жесты — pinch/rotate для 3D.
5. Производительность: 60 fps на desktop, ≥ 30 fps на бюджетном Android; 3D — lazy-load и упрощённые меши, fallback на 2D.
6. RU/KK для всех подписей; формулы не переводятся.
7. Состояние параметров сохраняется в `lab_sessions` (для статистики и «продолжить»).

## 4. Эталон

Реализован на этапе 5a: `packages/physics/src/uniform-motion.ts`, `apps/web/src/features/labs/uniform-motion-lab.tsx`, страница `/[locale]/labs/uniform-motion`. Ждёт утверждения владельцем.

Первая реализованная лаборатория — **Равномерное движение `S = vt`**: параметры `v`, `t`; анимация объекта; график `S(t)`; вопросы по графику. Проверяется на 390 / 768 / 1440 px, RU/KK, клавиатура, тёмная тема → утверждается владельцем как визуальный стандарт.

## 6. 3D-лаборатории (этап 5b, [ADR-0009](docs/adr/0009-3d-labs-and-ai-drafts.md))

- Слой `@knj/ui/game3d`: `GameScene3D` (свет, сетка, вращение и масштаб мышью и пальцем, «Вид по умолчанию», камера отъезжает на узких экранах — `fitWidth`), `Wedge3D`, `Spring3D`, `Tube3D`, `Arrow3D` (векторы рисуются поверх тел), `Polyline3D`, `Label3D`, `ViewToggle`, `useViewMode`.
- У каждой 3D-лаборатории есть 2D-представление той же модели (SVG) с теми же приборами. Переключатель «3D / 2D» всегда виден.
- Качество: high → low (без теней, pixelRatio 1, меньше полигонов) → 2D. Понижение — по подсказкам устройства, FPS за первые 2 с и потере контекста. Явный выбор ученика сохраняется и не понижается автоматически.
- Сцена загружается через `next/dynamic` с `ssr: false`, three.js не попадает на другие страницы.
- Каркас страницы 3D-лаборатории — `apps/web/src/features/labs/lab-frame-3d.tsx` (`LabFrame3D`); время модели — `useModelTime`.
- `GameChart` рисует несколько линий с легендой (`more`, `label`) и симметричную ось для колебаний (`yMin`).
- Лаборатории без движущихся тел анимируют процесс: в цепи заряды бегут по проводам со скоростью, пропорциональной току, «Запуск» и «Пауза» замыкают и размыкают ключ.
- Эталон 3D: «Бросок под углом» (`packages/physics/src/projectile.ts`, `apps/web/src/features/labs/projectile-*.tsx`).
- Окружение: опыт стоит в кабинете — `GameScene3D` с `room={{ width, depth, height, floorY, board }}`, или на площадке (сетка по умолчанию). Высокие установки вписываются по высоте (`fitHeight`). Тела не должны уходить под пол.
- Вид сцены `look`: `classic` (утверждён в ноябре 2026, по умолчанию) или `lab` — система дизайна лабораторий ([docs/lab-design-system.md](docs/lab-design-system.md), на проверке у владельца): основная тёплая палитра, метрическая сетка, оси, мягкие тени, реалистичный прибор, размерные линии и дуги углов, каркас `LabWorkbench` (инструменты слева, параметры и силы справа, шкала времени снизу). Пока применено к «Наклонной плоскости» и сцене «Броска под углом». Снимки: `docs/visual/lab-workbench/`.
- Параметр или прибор, нужный только в одном режиме (жёсткость пружины, удлинение), помечается `when: { param, value }`; виды фильтруют его через `isShown`.

## 7. Конструктор механики ([ADR-0010](docs/adr/0010-mechanics-constructor.md))

Новая лаборатория механики — по возможности **сценарий**, а не ручная модель:

1. Файл в `packages/physics/src/scenarios/`: параметры, результаты, `layout`, `duration`, `state`, `forces`, `status`, `charts` поверх решателя `chain`, `equilibrium` или `supported body`; добавить его в `SCENARIOS`.
2. Тесты: сценарий проходит `scenarioSchema`, на углах области параметров нет NaN, результат совпадает с формулой учебника.
3. Сообщения `labs.models.<code>.*` (RU/KK), миграция регистрации, черновики в `content/drafts/physics/<code>/`. Методист проверяет и публикует их «проверкой комплекта» на странице лаборатории.
4. Если нужной раскладки сцены нет, добавить её в `apps/web/src/features/labs/scenario/layout.ts` и в оба вида (3D и 2D).

## 8. Набор лабораторий ([ADR-0017](docs/adr/0017-lab-kit.md))

Лаборатории по спецификации (Ф-01 … М-16) строятся на общем наборе:

1. **Модель** — `KitLab` в `packages/physics/src/kit/` (или `packages/geometry`): zod-схема состояния, `limits`, `defaultState`, `fromPreset({values, options})`, `solve(state) → {values, issues, explain}`, `asks` (искомые величины и их единицы), `mistake` (типичные ошибки), `assumptions`. Общие части — в `@knj/lab-kit`: замечания трёх видов (`impossible`, `accident`, `note`, тексты `labs.kit.issue.<key>`), приборы с честной ценой деления, проверка ответа (1 %, «проверь единицы»), RK4 с событиями, метод Гаусса, CSV.
2. **Вид** — `apps/web/src/features/labs/kit/<code>-lab.tsx` в `KitFrame`: режим задачи и свободный режим, карточка задачи с серверной проверкой, замечания, «Как считала модель». Компоненты `@knj/ui/game`: `LabModeSwitch`, `LabTaskCard`, `LabIssues`, `InstrumentDial`, `LabSpeed`, `LabTable`, `GameChart` с курсором, касательной и площадью.
3. **Регистрация** — `PHYSICS_KIT_LABS`, `KIT_LABS` и `VIEWS` в вебе, миграция строки `labs`, черновик `content/drafts/physics/<code>/lab.json`.
4. **Связь с задачами** — `lab('<code>', '<ask>', unit=…, options=…, **values)` в генераторе; `check-drafts` проверяет, что модель даёт ответ шаблона.
5. **Тесты** — модель (формулы учебника, все замечания, типичные ошибки), e2e: задача → лаборатория → проверка.

**Геометрия (М-16, `code = geometry`).** Модель — пакет `@knj/geometry`: точная аналитическая геометрия (`solvePlane`, `solveSpace`), точные формы ответов (`exactForm`: 4√3, 5π/2), развёртки, сечения, вписанные и описанные шары. Вид — `apps/web/src/features/labs/kit/geometry/`: чертёж на плоскости и чертёж тела — SVG с собственной ортографической камерой, невидимые рёбра пунктиром (дополнение к ADR-0017). Связь с задачами — `lab('geometry', '<ask>', tol=GTOL, options={'figure': …}, **values)`; величины без единиц, допуск 0,5 %. В режиме задачи замер, равный искомому, тоже показывает «?».

**Блоки (Ф-08, `code = pulleys`).** Модель — `packages/physics/src/kit/pulleys.ts`: тела (грузы, бруски, рука, обод массивного блока) и нити с коэффициентами связи; каждая фаза движения — одна линейная система (`solveLinear`) для ускорений, натяжений и трения покоя; события фаз — пол, блок, остановка, обрыв. Вид — `apps/web/src/features/labs/kit/pulleys-lab.tsx`. Связь с задачами — `lab('pulleys', '<ask>', options={'scheme': …}, m1=…, m2=…)`.

**Маятник (Ф-17, `code = pendulum`).** Модель — `packages/physics/src/kit/pendulum.ts` (экспорт `swing`, чтобы не путать со старой моделью `math-pendulum`): RK4 по точному уравнению, точный период через AGM, системы отсчёта лифта и вагона, нить, которая не толкает и может порваться. Вид — `apps/web/src/features/labs/kit/pendulum-lab.tsx`. Связь с задачами — `lab('pendulum', '<ask>', options={'frame': …}, l=…, T=…, a=…)`; в задаче угол по умолчанию 5°.

**Калориметр (Ф-23, `code = calorimeter`).** Модель — `packages/physics/src/kit/calorimeter.ts`: тепловой баланс через энтальпию с фазовыми переходами воды, неизвестная c или C по измеренной температуре. Вид — `apps/web/src/features/labs/kit/calorimeter-lab.tsx`. Связь с задачами — `lab('calorimeter', '<ask>', options={'kind1': 'water', 'kind2': 'ice'}, m1=…, t1=…, m2=…, t2=…, tMeasured=…)`; тело k — `m<k>`, `t<k>`, `c<k>`, вещество — `kind<k>`.

**Свободная плата (Ф-30, `code = board`).** Модель — `packages/physics/src/kit/board.ts`: элементы на рёбрах сетки, метод узловых потенциалов (`solveLinear`), аварии пересчитывают цепь. Вид — `apps/web/src/features/labs/kit/board-lab.tsx`. Связь с задачами — `lab('board', '<ask>', options={'scheme': 'series' | 'parallel'}, E=…, r=…, R1=…, R2=…)`; спрашивать можно `R`, `I`, `U`, `P`, `eta`, `A`, `V`, `I1`–`I3`, `U1`–`U3`, `P1`, `P2`.

**Печь и нагреватель (Ф-24, `code = stove`).** Модель — `packages/physics/src/kit/stove.ts`: этапы нагрева, плавления и кипения вместе с сосудом, КПД нагревателя, теплота сгорания топлива. Вид — `apps/web/src/features/labs/kit/stove-lab.tsx`. Связь с задачами — `lab('stove', '<ask>', options={'heat': 'electric' | 'fuel', 'fuel': 'gas', 'content': 'water' | 'ice' | 'lead' | …, 'target': 'temp' | 'melt' | 'boil', 'etaUnknown': True}, P=…, time=…, eta=…, m=…, t0=…, tTarget=…, mf=…)`; спрашивать можно `tEnd`, `Q`, `Qneed`, `tau`, `mFuel`, `eta`, `melted`, `boiled`, `waterLeft`. В задачах сосуда по умолчанию нет.

**Равноускоренное движение (Ф-02, `code = accel`).** Модель — `packages/physics/src/kit/accel.ts`: точная x(t) с остановкой при торможении или разворотом, ворота, стоп-линия, препятствие, второе тело. Вид — `apps/web/src/features/labs/kit/accel-lab.tsx`. Связь с задачами — `lab('accel', '<ask>', options={'mode': 'brake' | 'const', 'units': 'kmh'}, v0=…, a=…, T=…, v=…, s=…, n=…, gate1=…, v0_2=…, a_2=…, start_2=…)`; неизвестные v₀, a, T модель находит из v и s. Спрашивать можно `x`, `v`, `speed`, `path`, `displacement`, `vAvg`, `a`, `aMod`, `v0`, `T`, `tStop`, `brakeDist`, `xStop`, `tGate1`, `vGate1`, `sN`, `meetTime`, `meetX`, `vMeet2`, `gap`, `vCrash`. Ускорение при торможении передаётся со знаком минус (`a='-a'`).

**Свободное падение и бросок тела (Ф-03, `code = throw`).** Модель — `packages/physics/src/kit/throw.ts`: бросок с высоты h под углом α (−90…90°), g Земли, Луны или Марса, мишень, стена, второй снаряд с задержкой. Вид — `apps/web/src/features/labs/kit/throw-lab.tsx`. Связь с задачами — `lab('throw', '<ask>', v0=…, angle=…, h=…, g=10, t=…, mark=…, n=…, T=…, L=…, H=…, v=…, targetX=…, targetY=…, wallX=…, wallH=…, v0_2=…, angle_2=…, h_2=…, delay_2=…)`; угол 90 — вверх, −90 — вниз, 0 — горизонтально; неизвестные v₀ или h модель находит из T, L, H или v. Спрашивать можно `tFlight`, `L`, `H`, `rise`, `tUp`, `vEnd`, `impactAngle`, `vTop`, `vx`, `vy0`, `v0`, `h`, `xAt`, `yAt`, `vAt`, `vyAt`, `tMarkUp`, `tMarkDown`, `vMark`, `sN`, `sLast`, `aimLow`, `aimHigh`, `meetTime`, `meetY`, `gap`, `dtLand`. g по умолчанию 10, как в банке.

**Законы Ньютона и трение (Ф-06, `code = newton`).** Модель — `packages/physics/src/kit/newton.ts` на решателе `solvePulledBody` (`mechanics/body.ts`): брусок с динамометром под углом β, лифт с весами, два динамометра. Вид — `apps/web/src/features/labs/kit/newton-lab.tsx`. Связь с задачами — `lab('newton', '<ask>', options={...}, m=…, m2=…, F=…, beta=…, F2=…, mu=…, muK=…, v0=…, T=…, g=…, a=…, P=…, ff=…, N=…)`; опции `scene` (`table`, `elevator`, `pair`), `uniform` (брусок движется равномерно), `sliding`. Неизвестные μ, F, m модель находит из равномерного движения, силы трения или ускорения; в лифте a — из веса P. Спрашивать можно `a`, `friction`, `frictionMax`, `frictionKin`, `N`, `Fmin`, `F`, `resultant`, `mu`, `m`, `v`, `s`, `tStop`, `sStop`, `decel`, `P`, `tension`, `overload`, `F1`. g по умолчанию 10, как в банке.

**Наклонная плоскость (Ф-07, `code = slope`).** Модель — `packages/physics/src/kit/slope.ts` на решателе `solveSlopeBody` (`mechanics/body.ts`). Вид — `apps/web/src/features/labs/kit/slope-lab.tsx`. Связь с задачами — `lab('slope', '<ask>', options={...}, alpha=…, L=…, h=…, m=…, p=…, F=…, mu=…, muK=…, v0=…, T=…, g=…, a=…, eff=…, ff=…)`; опции `force` (`along`, `horizontal`), `start` (`top`, `bottom`), `dir` (`up`, `down`), `uniform`. Угол модель находит из h и L, μ — из КПД, силы трения, ускорения или равномерного подъёма. Спрашивать можно `a`, `aBack`, `mgSin`, `N`, `friction`, `frictionKin`, `frictionMax`, `Fup`, `Fhold`, `alphaSlip`, `eff`, `Afr`, `Q`, `h`, `tEnd`, `vEnd`, `tStop`, `sStop`, `vAt`, `xAt`, `mu`. g по умолчанию 10.

**Тригонометрическая окружность (М-04, `code = trig`).** Модель — `packages/algebra/src/trig.ts` (ADR-0019). Вид — `apps/web/src/features/labs/kit/trig-lab.tsx`. Связь с задачами — `lab('trig', '<ask>', options={...}, angle=…, anglePi=…, a=…, k=…, from=…, to=…, fromPi=…, toPi=…, R=…, H=…, T=…, t=…, level=…)`; углы в градусах, `anglePi`/`fromPi`/`toPi` — в долях π; опции `fn` (`sin`, `cos`, `tg`, `ctg`), `op` (`eq`, `gt`, `ge`, `lt`, `le`), `ends` (`closed`, `open`, `leftOpen`, `rightOpen`), `unit` (`deg`, `rad`: в радианах считаются целые x), `scene` (`circle`, `wheel`). Слова `from` и `to` в Python — через `**{'from': …, 'to': …}`. Спрашивать можно `sin`, `cos`, `tg`, `ctg`, `rad`, `radPi`, `quarter`, `base`, `arc`, `nRoots`, `x1`, `xN`, `sumRoots`, `length`, `lengthPi`, `points`, `ints`, `h`, `hMax`, `hMin`, `tAbove`, `v`. Ответы «до сотых» с модельным точным значением не связывать.

## 5. Чек-лист приёмки лаборатории

- [ ] Использует только компоненты `packages/ui/game` и токены
- [ ] Модель покрыта тестами, допущения показаны
- [ ] RU/KK без переполнений
- [ ] Mobile/tablet/desktop
- [ ] Клавиатура и `aria-live` для результатов
- [ ] Бесплатное демо ограничено согласно тарифу (на сервере)
