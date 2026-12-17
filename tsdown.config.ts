import { clientBundle } from './shared/tsdown.client.ts'

export default clientBundle('dsh-agyswarmplus', ['src/index.ts'], {
  lib: {
    // These resolve from the DSH profile tree at runtime. Keeping them
    // external avoids duplicating cordis/schemastery/tool-service identities.
    external: [
      '@deepseek-ai/cordis',
      '@deepseek-ai/schemastery',
      '@deepseek-ai/dsh-tools',
      '@deepseek-ai/dsh-host-webserver',
      '@deepseek-ai/dsh-llm',
    ],
  },
})
