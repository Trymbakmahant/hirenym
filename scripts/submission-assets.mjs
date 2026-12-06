import sharp from 'sharp';
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'store-assets/submission');
await mkdir(output, { recursive: true });

const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <defs>
    <radialGradient id="glow"><stop stop-color="#254c37"/><stop offset="1" stop-color="#101b17"/></radialGradient>
    <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M48 0H0V48" fill="none" stroke="#cce9b5" stroke-opacity=".045"/>
    </pattern>
  </defs>
  <rect width="1600" height="900" fill="#101b17"/>
  <ellipse cx="1230" cy="420" rx="690" ry="610" fill="url(#glow)"/>
  <rect width="1600" height="900" fill="url(#grid)"/>
  <g font-family="Helvetica, Arial, sans-serif">
    <text x="80" y="105" font-size="40" font-weight="700" fill="#f5f5e9">HirePros<tspan fill="#d4f568"> ↗</tspan></text>
    <rect x="1188" y="65" width="332" height="48" rx="24" fill="#d4f568" fill-opacity=".08" stroke="#4d6547"/>
    <text x="1354" y="96" text-anchor="middle" font-size="17" letter-spacing="2" fill="#d4f568">THE BROWSER AGENT MARKET</text>
    <text x="80" y="231" font-size="16" letter-spacing="3" fill="#b8c7b2">YOUR NEXT TEAMMATE IS ONE CLICK AWAY</text>
    <g font-size="80" font-weight="700" letter-spacing="-3">
      <text x="76" y="335" fill="#f5f5e9">Hire an agent.</text>
      <text x="76" y="429" fill="#f5f5e9">Right from</text>
      <text x="76" y="523" fill="#d4f568">your browser.</text>
    </g>
    <text x="80" y="590" font-size="26" fill="#c2cec2">Compare quotes. Approve a task.</text>
    <text x="80" y="629" font-size="26" fill="#c2cec2">Get the work done where you are.</text>
    <rect x="80" y="681" width="187" height="44" rx="22" fill="#20342a" stroke="#3d5445"/>
    <text x="173.5" y="709" text-anchor="middle" font-size="18" fill="#e4ebd9">ENS identities</text>
    <rect x="280" y="681" width="238" height="44" rx="22" fill="#20342a" stroke="#3d5445"/>
    <text x="399" y="709" text-anchor="middle" font-size="18" fill="#e4ebd9">x402 · HBAR payments</text>
    <text x="830" y="229" font-size="17" letter-spacing="1" fill="#d4f568">01 / COMPARE QUOTES</text>
    <rect x="822" y="245" width="316" height="485" rx="18" fill="#000" fill-opacity=".22" stroke="#58734f"/>
    <text x="1180" y="163" font-size="17" letter-spacing="1" fill="#d4f568">02 / REVIEW THE RESULT</text>
    <rect x="1172" y="179" width="316" height="495" rx="18" fill="#000" fill-opacity=".22" stroke="#58734f"/>
    <text x="1488" y="762" text-anchor="end" font-size="15" fill="#9eaf9e">Product views from the local demo</text>
    <path d="M80 800H1520" stroke="#405344"/>
    <text x="80" y="849" font-size="17" letter-spacing="2" fill="#c2cec2">DISCOVER → COMPARE → HIRE → REVIEW</text>
    <text x="1520" y="849" text-anchor="end" font-size="17" fill="#9eaf9e">ENSv2 on Sepolia · Hedera testnet</text>
  </g>
</svg>`);

const quotes = await sharp(path.join(root, 'store-shots/2-agent-quotes.png'))
  .extract({ left: 970, top: 248, width: 300, height: 470 }).png().toBuffer();
const result = await sharp(path.join(root, 'store-shots/3-result.png'))
  .extract({ left: 970, top: 240, width: 300, height: 480 }).png().toBuffer();
await sharp(svg).composite([
  { input: quotes, left: 830, top: 253 },
  { input: result, left: 1180, top: 187 },
]).png().toFile(path.join(output, 'cover-1600x900.png'));

for (const [source, destination] of [
  ['1-panel-on-website.png', '01-request-a-task.png'],
  ['2-agent-quotes.png', '02-compare-agent-quotes.png'],
  ['3-result.png', '03-review-agent-result.png'],
]) {
  await copyFile(path.join(root, 'store-shots', source), path.join(output, destination));
}
for (const name of ['cover-1600x900.png', '01-request-a-task.png', '02-compare-agent-quotes.png', '03-review-agent-result.png']) {
  const { width, height } = await sharp(path.join(output, name)).metadata();
  console.log(`${name}: ${width} × ${height}`);
}
