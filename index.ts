import { chromium, type Browser } from 'playwright';

class WPSS {
    private static Browser: Browser

    static async init() {
        this.Browser = await chromium.launch({
            headless: true,
            args: [
                '--disable-gpu',
                '--no-sandbox',
                '--disable-dev-shm-usage'
            ]
        })

        if (!this.Browser) {
            throw new Error('grr....');
        }

        console.log('browser initialized')
    }

    static async close() {
        if (this.Browser) {
            await this.Browser.close()
            console.log('Browser closed')
        }
    }

    static async snapshot(url: string, selector: string, transparent: boolean = true) {
        const page = await this.Browser.newPage()

        try {
            try {
                new URL(url)
            } catch {
                throw new Error(`Invalid URL: ${url}`)
            }

            await page.goto(url, { waitUntil: 'load', timeout: 30000 })
            await page.waitForSelector(selector, { timeout: 10000 })
            await page.evaluate(async () => { await document.fonts.ready })

            const locator = page.locator(selector)
            const res = await locator.screenshot({
                type: 'png',
                omitBackground: transparent,
                timeout: 10000,
                animations: 'disabled'
            })

            return res
        } catch (err) {
            console.error(err)
            return null
        } finally {
            await page.close()
        }
    }
}

const MAX_CONCURRENCY = 10
let CURRENT_CONCURRENCY = 0

if (import.meta.main) {
    await WPSS.init()
    const port = Bun.env.PORT || 50690

    const cleanup = async () => {
        console.log('\nShutting down...')
        await WPSS.close()
        process.exit(0)
    }
    process.on('SIGINT', cleanup)
    process.on('SIGTERM', cleanup)

    Bun.serve({
        port,
        async fetch(req) {
            const url = new URL(req.url)

            if (url.pathname === "/ss") {
                if (CURRENT_CONCURRENCY >= MAX_CONCURRENCY) {
                    return new Response("Too Many Requests", { status: 429 })
                }

                let targetUrl: string | null = null
                let selector: string | null = null

                if (req.method === "GET") {
                    targetUrl = url.searchParams.get("url")
                    selector = url.searchParams.get("selector")
                } else if (req.method === "POST") {
                    try {
                        const body: any = await req.json()
                        targetUrl = body.url
                        selector = body.selector
                    } catch (err) {
                        return new Response("Invalid JSON", { status: 400 })
                    }
                } else {
                    return new Response("Method not allowed", { status: 405 })
                }

                if (!targetUrl || !selector) {
                    return new Response("Missing 'url' or 'selector' parameters", { status: 400 })
                }

                CURRENT_CONCURRENCY++
                try {
                    console.log(`[${req.method}] Taking snapshot: ${targetUrl} (${selector})`)
                    const img = await WPSS.snapshot(targetUrl, selector)

                    if (!img) {
                        return new Response("Failed to capture screenshot", { status: 500 })
                    }

                    return new Response(img as any, {
                        headers: {
                            "Content-Type": "image/png"
                        }
                    })
                } finally {
                    CURRENT_CONCURRENCY--
                }
            }

            return new Response("Not Found", { status: 404 })
        }
    })

    console.log(`Server running on http://localhost:${port}`)
}
