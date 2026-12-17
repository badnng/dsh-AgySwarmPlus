import type { SwarmT } from './locales.ts';
type Request = {
    query: string;
    quoted?: boolean;
    signal: AbortSignal;
};
/** The draft holds a stable team identifier. Only send-time serialization reads the report. */
export declare function resultSource(t: SwarmT): {
    trigger: string;
    name: string;
    order: number;
    showGroupTitle: boolean;
    candidates({ sessionId }: {
        sessionId: string;
    }, { query, signal, quoted }: Request): Promise<{
        name: string;
        icon: string;
        section: string;
        description: string;
        hint: string;
        value: string;
    }[]>;
    onPick({ candidate }: {
        candidate: {
            value?: string;
        };
    }): {
        insert: {
            source: string;
            ref: string;
            label: string;
            appearance: string;
            clipboardText: string;
        };
    } | undefined;
    codec: {
        clipboardText: (ref: string) => string;
        serialize(ref: string, signal: AbortSignal): Promise<string>;
    };
};
export interface ResultTriggers {
    registerSource(source: ReturnType<typeof resultSource>): () => void;
}
export {};
