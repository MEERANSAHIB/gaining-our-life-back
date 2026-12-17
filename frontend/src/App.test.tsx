import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import App from './App';

describe('LifeBack App', () => {
  it('renders idle detox timer without auto-starting', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Gaining Our Life Back' })).toBeInTheDocument();
    expect(screen.getByText('Ready to start')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start detox lap/i })).toBeInTheDocument();
  });
});
