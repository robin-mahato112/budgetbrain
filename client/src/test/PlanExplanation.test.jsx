import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlanExplanation from '../components/dashboard/PlanExplanation';
import { chatService } from '../services/chatService';

vi.mock('../services/chatService', () => ({ chatService: { explainSafeToSpend: vi.fn() } }));
const state = { currency: 'AUD', availableBalance: 305.19, upcomingObligationsTotal: 21.37, safetyBuffer: 30.15, safeToSpend: 253.67 };

describe('explaining a saved spending result', () => {
  beforeEach(() => vi.clearAllMocks());
  it('explains totals locally and omits unavailable AI controls', () => {
    render(<PlanExplanation state={state} />);
    fireEvent.click(screen.getByText('Explain this'));
    expect(screen.getByText(/\$253.67 remains to spend/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Groq/ })).not.toBeInTheDocument();
    expect(chatService.explainSafeToSpend).not.toHaveBeenCalled();
  });
  it('shows a shortfall locally and only requests narration after explicit sharing', async () => {
    chatService.explainSafeToSpend.mockRejectedValueOnce(new Error('Offline'));
    render(<PlanExplanation state={{ ...state, availableBalance: 12.13, safeToSpend: -39.39, aiNarrationAvailable: true }} />);
    fireEvent.click(screen.getByText('Explain this'));
    expect(screen.getByText(/short by \$39.39/)).toBeVisible();
    expect(chatService.explainSafeToSpend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Share these totals with Groq' }));
    expect(chatService.explainSafeToSpend).toHaveBeenCalledWith({ currency: 'AUD', currentBalance: 12.13, billsDueByPayday: 21.37, safetyBuffer: 30.15, safeToSpend: -39.39 });
    expect(await screen.findByRole('status')).toHaveTextContent('Your calculation is shown above');
    expect(screen.getByText(/short by \$39.39/)).toBeVisible();
  });
});
