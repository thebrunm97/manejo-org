// src/components/Common/DebouncedTextField.tsx

import React, { useState, useEffect, useRef, ChangeEvent } from 'react';

interface DebouncedTextFieldProps {
    value: string;
    onChange: (value: string) => void;
    delay?: number;
    label?: string;
    name?: string;
    type?: string;
    required?: boolean;
    error?: boolean;
    helperText?: string;
    placeholder?: string;
    multiline?: boolean;
    rows?: number;
    className?: string;
    disabled?: boolean;
    inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
    // Legacy MUI props — accepted but ignored for compatibility during migration
    variant?: string;
    fullWidth?: boolean;
    InputLabelProps?: any;
    size?: string;
}

/**
 * TextField com debounce para evitar atualizações excessivas de estado global.
 * Versão nativa Tailwind (sem MUI).
 */
const DebouncedTextField: React.FC<DebouncedTextFieldProps> = ({
    value,
    onChange,
    delay = 500,
    label,
    name,
    type = 'text',
    required,
    error,
    helperText,
    placeholder,
    multiline,
    rows,
    className,
    disabled,
    inputProps,
    // Destructure legacy props so they don't get spread
    variant: _variant,
    fullWidth: _fullWidth,
    InputLabelProps: _inputLabelProps,
    size: _size
}) => {
    // Estado local para feedback instantâneo enquanto digita
    const [localValue, setLocalValue] = useState(value || '');

    // O que foi digitado e o pai ainda não recebeu
    const pendente = useRef<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const ultimoOnChange = useRef(onChange);
    useEffect(() => { ultimoOnChange.current = onChange; }, [onChange]);

    const enviar = useRef(() => {
        clearTimeout(timer.current);
        if (pendente.current === null) return;
        const valor = pendente.current;
        pendente.current = null;
        ultimoOnChange.current(valor);
    }).current;

    // Sincroniza quando o pai muda (reset externo ou carregamento inicial), sem
    // apagar o que está sendo digitado.
    useEffect(() => {
        if (pendente.current === null) setLocalValue(value || '');
    }, [value]);

    // Ao sair da tela, entrega o que faltava: esperar o tempo perderia o texto.
    useEffect(() => enviar, [enviar]);

    const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setLocalValue(e.target.value);
        pendente.current = e.target.value;
        clearTimeout(timer.current);
        timer.current = setTimeout(enviar, delay);
    };

    const baseClasses = `w-full px-3 py-2 rounded-md border bg-white text-sm text-gray-900 
        placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main 
        disabled:bg-gray-100 disabled:cursor-not-allowed transition-colors
        ${error ? 'border-red-500 focus:ring-red-500/30 focus:border-red-500' : 'border-gray-300'}`;

    return (
        <div className={`flex flex-col gap-1 w-full ${className || ''}`}>
            {label && (
                <label
                    htmlFor={name}
                    className={`text-sm font-medium ${error ? 'text-red-600' : 'text-gray-700'}`}
                >
                    {label}
                    {required && <span className="text-red-500 ml-0.5">*</span>}
                </label>
            )}
            {multiline ? (
                <textarea
                    id={name}
                    name={name}
                    value={localValue}
                    onChange={handleChange}
                    onBlur={enviar}
                    placeholder={placeholder}
                    rows={rows || 3}
                    disabled={disabled}
                    required={required}
                    aria-invalid={!!error}
                    className={baseClasses}
                />
            ) : (
                <input
                    id={name}
                    name={name}
                    type={type}
                    value={localValue}
                    onChange={handleChange}
                    onBlur={enviar}
                    placeholder={placeholder}
                    disabled={disabled}
                    required={required}
                    aria-invalid={!!error}
                    className={baseClasses}
                    {...inputProps}
                />
            )}
            {helperText && (
                <p className={`text-xs min-h-[1rem] ${error ? 'text-red-500' : 'text-gray-500'}`}>
                    {helperText}
                </p>
            )}
        </div>
    );
};

export default DebouncedTextField;
