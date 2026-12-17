import { createDiscreteApi, darkTheme } from 'naive-ui';

const discrete = createDiscreteApi(['message', 'dialog'], {
  configProviderProps: { theme: darkTheme },
});

export const message = discrete.message;
export const dialog = discrete.dialog;