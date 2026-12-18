/// <reference types="vite/client" />

import type { PlantPetApi } from '../electron/preload'

declare global {
  interface Window {
    plantPet: PlantPetApi
  }
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}
