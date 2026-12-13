/// <reference types="astro/client" />
declare namespace App {
  interface Locals { runtime: { env: { PUBLIC_API?: { get(path: string): Promise<Response> } } } }
}
