export async function resolveLazy(loader: () => Promise<any>, retries = 3, delay = 1000): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      const mod = await loader()
      return mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod
    } catch (err) {
      if (attempt >= retries) throw err
      await new Promise((resolve) => setTimeout(resolve, delay * 2 ** attempt))
    }
  }
}
