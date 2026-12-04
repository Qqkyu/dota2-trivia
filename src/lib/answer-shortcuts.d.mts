export declare function shouldHandleAnswerShortcut(
  event: {
    defaultPrevented?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
    target?: EventTarget | null;
  },
  options?: { allowedInput?: EventTarget | null },
): boolean;
