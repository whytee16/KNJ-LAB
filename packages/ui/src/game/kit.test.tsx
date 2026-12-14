import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fmtNum,
  InstrumentDial,
  LabIssues,
  LabModeSwitch,
  LabTaskCard,
  readSeries,
  type LabCheckStatus,
} from './index.ts';

afterEach(cleanup);

const status: Record<LabCheckStatus, string> = {
  correct: 'Совпало',
  wrong: 'Не совпало',
  units: 'Проверь единицы',
  mistake: 'Похоже на ошибку:',
  invalid: 'Введите число',
  blocked: 'Так быть не может',
  limit: 'Слишком много попыток',
};
const taskLabels = {
  title: 'Задача',
  answer: 'Мой ответ',
  check: 'Проверить',
  checking: 'Проверяю…',
  explain: 'Как считала модель',
  status,
};

describe('lab kit', () => {
  it('formats numbers with a decimal comma and a real minus', () => {
    expect(fmtNum(-2.5)).toBe('−2,5');
    expect(fmtNum(1 / 3, 2)).toBe('0,33');
    expect(fmtNum(NaN)).toBe('—');
  });

  it('task card checks the answer and reveals the model steps only after a check', async () => {
    const onCheck = vi
      .fn()
      .mockResolvedValue({ status: 'mistake', detail: 'среднее арифметическое' });
    render(
      <LabTaskCard
        statement="Найдите среднюю скорость."
        askLabel="v_ср"
        unit="м/с"
        labels={taskLabels}
        onCheck={onCheck}
        explain={<p>v = s/t</p>}
      />,
    );
    expect(screen.queryByTestId('lab-explain-toggle')).toBeNull();
    fireEvent.change(screen.getByTestId('lab-answer'), { target: { value: '50' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('lab-check'));
    });
    expect(onCheck).toHaveBeenCalledWith('50');
    expect(screen.getByTestId('lab-check-result').textContent).toContain('среднее арифметическое');
    fireEvent.click(screen.getByTestId('lab-explain-toggle'));
    expect(screen.getByTestId('lab-explain').textContent).toBe('v = s/t');
  });

  it('mode switch and restore button', () => {
    const onMode = vi.fn();
    const onRestore = vi.fn();
    render(
      <LabModeSwitch
        mode="task"
        onMode={onMode}
        onRestore={onRestore}
        canRestore
        labels={{
          task: 'Задача',
          free: 'Свободный режим',
          restore: 'Вернуть числа задачи',
          group: 'Режим',
        }}
      />,
    );
    expect(screen.getByTestId('lab-mode-task').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('lab-mode-free'));
    expect(onMode).toHaveBeenCalledWith('free');
    fireEvent.click(screen.getByTestId('lab-restore'));
    expect(onRestore).toHaveBeenCalled();
  });

  it('issues: «так быть не может» comes first and is an alert', () => {
    render(
      <LabIssues
        items={[
          { kind: 'note', text: 'угол больше 10°' },
          { kind: 'impossible', text: 'путь не равен v·t' },
        ]}
        labels={{ impossible: 'Так быть не может.', accident: 'Авария.', note: 'Внимание.' }}
      />,
    );
    const items = Array.from(screen.getByTestId('lab-issues').children) as HTMLElement[];
    expect(items[0]!.dataset.kind).toBe('impossible');
    // The live role sits inside the list item, so the list holds only list items (axe `list`).
    expect(items[0]!.tagName).toBe('LI');
    expect(items[0]!.querySelector('[role=alert]')?.textContent).toContain('путь не равен v·t');
  });

  it('instrument shows OL on overflow and a dash when burnt', () => {
    const labels = {
      overflow: 'зашкал',
      burnt: 'сгорел',
      reversed: 'обратная полярность',
      range: 'Шкала',
    };
    const { rerender } = render(
      <InstrumentDial
        name="Амперметр"
        symbol="A"
        unit="А"
        max={0.6}
        reading={{ shown: 0.6, division: 0.02, overflow: true, reversed: false, burnt: false }}
        labels={labels}
      />,
    );
    expect(screen.getByTestId('instrument-A').textContent).toContain('OL');
    rerender(
      <InstrumentDial
        name="Амперметр"
        symbol="A"
        unit="А"
        max={0.6}
        reading={{ shown: 0, division: 0.02, overflow: false, reversed: false, burnt: true }}
        labels={labels}
      />,
    );
    expect(screen.getByTestId('instrument-A').textContent).toContain('сгорел');
  });

  it('chart probe reads value, slope and area of a polyline', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 2, y: 4 },
      { x: 4, y: 4 },
    ];
    const r = readSeries(line, 3);
    expect(r.y).toBe(4);
    expect(r.slope).toBe(0);
    expect(r.area).toBeCloseTo(4 + 4); // triangle 0..2 + rectangle 2..3
    expect(readSeries(line, 1)).toMatchObject({ y: 2, slope: 2, area: 1 });
  });
});
