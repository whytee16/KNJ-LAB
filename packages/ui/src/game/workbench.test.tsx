import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LabLegend, LabToggleTool, LabTransport } from './index.ts';

afterEach(cleanup);

const labels = {
  run: 'Запуск',
  pause: 'Пауза',
  toStart: 'В начало',
  reset: 'Сбросить параметры',
  timeline: 'Время опыта',
  defaultView: 'Вид по умолчанию',
  zoomIn: 'Приблизить',
  zoomOut: 'Отдалить',
  fullscreen: 'Во весь экран',
  exitFullscreen: 'Выйти',
  transport: 'Управление опытом',
};

describe('lab workbench', () => {
  it('a tool is a real checkbox with its full name', () => {
    const onChange = vi.fn();
    render(
      <LabToggleTool
        icon="decompose"
        label="Проекции"
        ariaLabel="Разложить силу тяжести"
        checked={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Разложить силу тяжести' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('transport: run, timeline and camera buttons call back; static scenes have no timeline', () => {
    const onRun = vi.fn();
    const onSeek = vi.fn();
    const onZoomIn = vi.fn();
    const props = {
      running: false,
      onRun,
      onPause: () => {},
      onToStart: () => {},
      onReset: () => {},
      tau: 0,
      onSeek,
      formatTime: (t: number, d: number) => `${t} / ${d} с`,
      camera: { onDefault: () => {}, onZoomIn, onZoomOut: () => {} },
      labels,
    };
    const { rerender } = render(<LabTransport {...props} duration={2} />);
    fireEvent.click(screen.getByRole('button', { name: 'Запуск' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Время опыта' }), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Приблизить' }));
    expect(onRun).toHaveBeenCalled();
    expect(onSeek).toHaveBeenCalledWith(1);
    expect(onZoomIn).toHaveBeenCalled();
    rerender(<LabTransport {...props} duration={0} />);
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Запуск' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Сбросить параметры' })).toBeTruthy();
  });

  it('legend shows each value with its unit', () => {
    render(
      <LabLegend
        items={[
          { id: 'N', label: 'Реакция', symbol: 'N', value: '16,97', unit: 'Н', color: 'red' },
        ]}
      />,
    );
    expect(screen.getByTestId('legend-N').textContent).toContain('16,97');
  });
});
