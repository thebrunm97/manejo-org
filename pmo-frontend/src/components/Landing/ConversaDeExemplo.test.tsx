import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import ConversaDeExemplo from './ConversaDeExemplo';

let aparecer: () => void;
let desligou = 0;

beforeEach(() => {
    vi.useFakeTimers();
    desligou = 0;
    vi.stubGlobal('IntersectionObserver', class {
        constructor(avisa: (e: { isIntersecting: boolean }[]) => void) { aparecer = () => avisa([{ isIntersecting: true }]); }
        observe() { /* só avisa quando o teste mandar */ }
        disconnect() { desligou++; }
    });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

test('a conversa só começa quando o celular aparece na tela, e o bot digita antes de falar', () => {
    render(<ConversaDeExemplo />);
    passar(20000);
    expect(screen.getByTestId('conversa')).toBeEmptyDOMElement();

    act(() => aparecer());
    passar(600);
    expect(screen.getByTestId('conversa')).toHaveTextContent('Semeei tomate hoje');
    expect(screen.getByTestId('digitando')).toBeInTheDocument();
    expect(screen.getByText('digitando…')).toBeInTheDocument();

    passar(2100);
    expect(screen.getByTestId('conversa')).toHaveTextContent('Quanto foi de tomate?');
    expect(screen.queryByTestId('digitando')).toBeNull();

    passar(10000);
    expect(screen.getByTestId('conversa')).toHaveTextContent('Anotado no seu caderno');
});

test('dá para ver de novo', () => {
    render(<ConversaDeExemplo />);
    act(() => aparecer());
    passar(11000);
    fireEvent.click(screen.getByRole('button', { name: 'Ver de novo' }));
    expect(screen.getByTestId('conversa')).toBeEmptyDOMElement();
    act(() => aparecer());
    passar(11000);
    expect(screen.getByTestId('conversa')).toHaveTextContent('Anotado no seu caderno');
});

test('quem pede menos movimento vê a conversa pronta, sem animação', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<ConversaDeExemplo />);
    expect(screen.getByTestId('conversa')).toHaveTextContent('Anotado no seu caderno');
    expect(screen.queryByRole('button')).toBeNull();
});

test('sair da página no meio não deixa relógio ligado', () => {
    const { unmount } = render(<ConversaDeExemplo />);
    act(() => aparecer());
    passar(600);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(desligou).toBeGreaterThan(0);
});
