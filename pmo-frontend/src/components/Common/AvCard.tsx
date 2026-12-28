import React, { ReactNode } from 'react';
import { cn } from '../../utils/cn';

interface AvCardProps {
    title?: string;
    action?: ReactNode;
    children: ReactNode;
    noPadding?: boolean;
    className?: string;
}

const AvCard: React.FC<AvCardProps> = ({
    title,
    action,
    children,
    noPadding = false,
    className
}) => {
    return (
        <div className={cn("bg-white rounded-2xl border border-stone-200 flex flex-col h-full", className)}>
            {(title || action) && (
                <div className="flex justify-between items-center px-5 py-3.5 min-h-[56px] border-b border-stone-200">
                    {title && (
                        <h6 className="font-outfit text-base font-bold text-stone-900">
                            {title}
                        </h6>
                    )}
                    {action && (
                        <div>
                            {action}
                        </div>
                    )}
                </div>
            )}

            <div className={cn("flex-grow", noPadding ? "p-0" : "p-5")}>
                {children}
            </div>
        </div>
    );
};

export default AvCard;
