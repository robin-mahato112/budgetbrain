import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Runway from '../components/planning/Runway';

let insights;
vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({ insights }) }));
const spend = (field, value) => fireEvent.change(screen.getByRole('textbox', { name: field }), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const result = () => screen.getByRole('status');

describe('Dashboard runway', () => {
  beforeEach(() => {
    insights = {
      moneyMode: { status: 'watch', currentBalance: 200, hasBalance: true, nextPayday: '2026-04-04', daysUntilPayday: 3 },
      pace: { daily: 20, sampleDays: 28, model: 'weekday', confidence: 'medium' },
      forecast: {
        today: '2026-04-01',
        beforePayday: [
          { id: 'cinema', kind: 'schedule', type: 'expense', name: 'Cinema', amount: 30, essential: false, date: '2026-04-01' },
          { id: 'maybe', kind: 'shift', type: 'income', name: 'Standby', amount: 900, confirmed: false, date: '2026-04-01' },
          { id: 'shift', kind: 'shift', type: 'income', name: 'Cafe', amount: 60, confirmed: true, date: '2026-04-02' },
          { id: 'rent', kind: 'schedule', type: 'expense', name: 'Rent', amount: 160, essential: true, date: '2026-04-03' },
        ],
      },
    };
  });

  it('allows a weekday projection to be replaced by a fixed daily limit and restored', () => {
    insights.pace.nextSeven = [10, 70, 10, 15, 15, 15, 15];
    render(<Runway />);
    expect(result()).toHaveTextContent('$20 short');
    expect(screen.getByText(/Weekday estimates/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Daily extras' })).toHaveValue('30');
    click(/Set a flat limit/);
    expect(result()).toHaveTextContent('Yes, with $0.01 left');
    click('Reset scenario');
    expect(result()).toHaveTextContent('$20 short');
    spend('Daily extras', '0');
    expect(result()).toHaveTextContent('Yes, with $70 left');
  });

  it('stays hidden until both the forecast and payday setup are available', () => {
    insights.moneyMode.status = 'setup';
    const { container, rerender } = render(<Runway />);
    expect(container).toBeEmptyDOMElement();
    insights = undefined;
    rerender(<Runway />);
    expect(container).toBeEmptyDOMElement();
  });

  it('starts at the estimated daily pace, skips unconfirmed pay and explains the daily low', () => {
    render(<Runway />);
    expect(result()).toHaveTextContent('Yes, with $10 left');
    expect(screen.getByRole('textbox', { name: 'Daily extras' })).toHaveValue('20');
    expect(screen.getByText(/28 days/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Standby/ })).not.toBeInTheDocument();
    const slider = screen.getByRole('slider', { name: 'Inspect daily low' });
    expect(slider).toHaveAttribute('aria-valuetext', '3 Apr, low $10, close $10');
    fireEvent.change(slider, { target: { value: '1' } });
    expect(slider).toHaveAttribute('aria-valuetext', '2 Apr, low $150, close $190');
    expect(screen.getByText(/Cafe \+\$60/)).toBeInTheDocument();
  });

  it('simulates losing a shift and combines recovery steps without changing saved data', () => {
    const before = JSON.stringify(insights);
    render(<Runway />);
    const shifts = screen.getByRole('combobox', { name: /shift falls through/ });
    fireEvent.change(shifts, { target: { value: 'shift' } });
    expect(result()).toHaveTextContent('What if');
    expect(result()).toHaveTextContent('$50 short');
    click(/Pause \$30.*\$20 still short/);
    expect(result()).toHaveTextContent('$20 short');
    click(/Reduce extras to \$13.33\/day/);
    expect(result()).toHaveTextContent('Yes, with $0.01 left');
    fireEvent.click(screen.getByRole('checkbox', { name: /Pause/ }));
    expect(result()).toHaveTextContent('$29.99 short');
    click('Reset scenario');
    expect(shifts).toHaveValue('');
    expect(result()).toHaveTextContent('Yes, with $10 left');
    expect(screen.getByRole('link', { name: /Planner/ })).toHaveAttribute('href', '/planner');
    expect(JSON.stringify(insights)).toBe(before);
  });

  it('shows the effect of each individual recovery option and applies a selected change', () => {
    render(<Runway />);
    spend('One-off spend today', '35');
    expect(result()).toHaveTextContent('$25 short');
    expect(screen.getByRole('button', { name: /Pause \$30.*Closes the gap/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reduce extras to \$11.66\/day.*Closes the gap/ })).toBeInTheDocument();
    click(/Skip the \$35 purchase.*Closes the gap/);
    expect(result()).toHaveTextContent('Yes, with $10 left');
    spend('One-off spend today', '35');
    click(/Reduce extras/);
    expect(result()).toHaveTextContent('Yes, with $0.02 left');
  });

  it('reports an essential shortfall even if a later deposit puts the closing balance above zero', () => {
    insights.moneyMode.currentBalance = 150;
    insights.forecast.beforePayday[3].date = '2026-04-02';
    insights.pace = { daily: null, sampleDays: 0 };
    render(<Runway />);
    expect(screen.getByText(/No pace estimate/)).toBeInTheDocument();
    expect(result()).toHaveTextContent('$40 short');
    expect(result()).toHaveTextContent('2 Apr');
    expect(screen.getByText(/Even with essentials only/)).toHaveTextContent('$10');
    click(/Pause \$30/);
    expect(result()).toHaveTextContent('$10 short');
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '2 Apr, low -$10, close $50');
  });

  it('shows no stale answer when an amount is invalid and handles fractional input', () => {
    render(<Runway />);
    for (const value of ['-5', '0.123', '1e3', '100000001']) {
      spend(/Daily extras/, value);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    }
    spend(/Daily extras/, '.50');
    expect(result()).toHaveTextContent('Yes, with $68.50 left');
  });

  it('shows scheduled costs alone on a one-day runway without history', () => {
    insights.moneyMode.nextPayday = '2026-04-02';
    insights.moneyMode.daysUntilPayday = 1;
    insights.forecast.beforePayday = [];
    delete insights.pace;
    render(<Runway />);
    expect(result()).toHaveTextContent('Scheduled costs fit');
    expect(result()).toHaveTextContent('1 day to 2 Apr');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    spend('Daily extras', '200');
    expect(result()).toHaveTextContent('Yes, with $0 left');
  });
});
