import { useState } from 'react';

export type ViewDataState = 'populated' | 'loading' | 'empty';

export function useDemoViewMode(initialState: ViewDataState = 'populated') {
  const [viewState, setViewState] = useState<ViewDataState>(initialState);
  return {
    viewState,
    setViewState,
  };
}
