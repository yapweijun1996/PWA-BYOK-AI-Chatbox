import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { chromePath } from "./browser-launch.mjs";

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
});
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      locale: "en-US",
      viewport: { width, height: 850 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.callRequests = [];
      window.callSent = [];
      window.callStopped = 0;
      const track = {
        enabled: true,
        stop() {
          window.callStopped++;
        },
      };
      const stream = {
        getTracks: () => [track],
        getAudioTracks: () => [track],
      };
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: async () => stream },
      });
      window.AudioContext = class {
        createAnalyser() {
          return {
            fftSize: 32,
            getByteTimeDomainData(data) {
              data.fill(128);
            },
          };
        }
        createMediaStreamSource() {
          return { connect() {} };
        }
        async close() {}
      };
      window.RTCPeerConnection = class {
        connectionState = "connected";
        addTrack() {}
        createDataChannel(name) {
          if (name !== "oai-events") throw new Error("wrong channel");
          const channel = {
            readyState: "open",
            close() {
              this.readyState = "closed";
            },
            send(data) {
              window.callSent.push(JSON.parse(data));
              if (JSON.parse(data).type === "session.close")
                queueMicrotask(() =>
                  channel.onmessage({
                    data: JSON.stringify({
                      type: "session.closed",
                      reason: "close_requested",
                      usage: { seconds: 5 },
                    }),
                  }),
                );
            },
          };
          this.channel = channel;
          return channel;
        }
        async createOffer() {
          return { type: "offer", sdp: "fake offer" };
        }
        async setLocalDescription(offer) {
          this.localDescription = offer;
        }
        async setRemoteDescription() {
          setTimeout(() => {
            for (const event of [
              { type: "session.started", session: { id: "fake" } },
              {
                type: "session.input_transcript.delta",
                delta: "Hello there",
                start_ms: 1000,
                end_ms: 2000,
              },
              {
                type: "session.output_transcript.delta",
                delta: "Hello back",
                start_ms: 3000,
                end_ms: 4000,
              },
            ])
              this.channel.onmessage({ data: JSON.stringify(event) });
          }, 250);
        }
        close() {}
      };
      const originalFetch = window.fetch;
      window.fetch = async (url, init) => {
        if (String(url).startsWith("https://api.openai.com/v1/")) {
          window.callRequests.push({
            url: String(url),
            authorization: init?.headers?.Authorization,
            body: init?.body,
          });
          if (String(url).endsWith("/live/sessions"))
            return new Response(
              JSON.stringify({
                session: { id: "fake" },
                transport: { sdp: "answer" },
              }),
              { status: 201, headers: { "Content-Type": "application/json" } },
            );
          throw new Error("Unexpected model request");
        }
        return originalFetch(url, init);
      };
    });
    await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:55167/");
    await page.getByRole("button", { name: "Start a new chat" }).click();
    await page.getByRole("button", { name: "Voice call" }).click();
    await page
      .getByText(
        "Add or unlock an OpenAI key in Settings → AI providers to use voice calls.",
      )
      .waitFor();
    await page.getByRole("button", { name: "Configure a provider" }).click();
    await page.getByRole("button", { name: "OpenAI", exact: true }).click();
    await page.getByPlaceholder("Enter API key or token").fill("test-call-key");
    await page.getByRole("button", { name: "Use key", exact: true }).click();
    await page.getByText("Key saved on this device.").waitFor();
    await page.getByRole("button", { name: "Back to chat" }).click();
    await page.getByRole("button", { name: "Voice call" }).click();
    await page.getByText("Connecting…", { exact: true }).first().waitFor();
    await page.getByText(/Live 0:0/).waitFor();
    await page.locator(".call-transcript").getByText("Hello there").waitFor();
    await page.locator(".call-transcript").getByText("Hello back").waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Voice input" }).isDisabled(),
      true,
    );
    await page.getByRole("button", { name: "End call" }).click();
    await page
      .locator(".message.user")
      .getByText("Hello there", { exact: false })
      .waitFor();
    assert.equal(await page.evaluate(() => window.callStopped), 1);
    assert.deepEqual(await page.evaluate(() => window.callSent), [
      { type: "session.close" },
    ]);
    const requests = await page.evaluate(() => window.callRequests);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://api.openai.com/v1/live/sessions");
    assert.equal(requests[0].authorization, "Bearer test-call-key");
    assert.equal(JSON.parse(requests[0].body).transport.sdp, "fake offer");
    assert.equal(await page.locator(".message.assistant").count(), 0);
    await page.waitForFunction(
      () =>
        new Promise((resolve) => {
          const request = indexedDB.open("luma-chat");
          request.onerror = () => resolve(false);
          request.onsuccess = () => {
            const db = request.result;
            const all = db
              .transaction("conversations")
              .objectStore("conversations")
              .getAll();
            all.onsuccess = () => {
              const saved = all.result.some((chat) =>
                chat.messages.some((message) =>
                  message.content.includes("Hello there"),
                ),
              );
              db.close();
              resolve(saved);
            };
            all.onerror = () => {
              db.close();
              resolve(false);
            };
          };
        }),
    );
    await page.reload();
    await page
      .locator(".message.user")
      .getByText("Hello there", { exact: false })
      .waitFor();
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "PASS: direct BYOK voice calls and saved transcripts at mobile and desktop widths",
  );
} finally {
  await browser.close();
}
