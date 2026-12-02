import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NATIVE = join(ROOT, 'native');
const env = {
  ...process.env,
  JAVA_HOME: process.env.JAVA_HOME ?? 'C:\\Users\\fino\\Android\\jdk21',
  ANDROID_HOME: process.env.ANDROID_HOME ?? 'D:\\Android\\sdk',
};

execSync('node scripts/export-native-strings.mjs', { cwd: ROOT, stdio: 'inherit' });
writeFileSync(
  join(NATIVE, 'app', 'src', 'main', 'assets', 'brands.json'),
  JSON.stringify(JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'brands.json'), 'utf8')).map(({ id, name, match, kind, color, short, icon }) => ({ id, name, match, kind, color, short, icon: !!icon }))),
);
execSync('node scripts/export-native-icons.mjs', { cwd: ROOT, stdio: 'inherit' });
const versionCode = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60_000);
const day = new Date().toISOString().slice(0, 10).replaceAll('-', '.');
const versionName = `${day}.${versionCode % 1440}`;
const gradle = (task, appId) => {
  const args = `${task} --no-daemon -q -PraittaVersionCode=${versionCode} -PraittaVersionName=${versionName}${appId ? ` -PraittaAppId=${appId} -PraittaPlay=true` : ''}`;
  execSync(process.platform === 'win32' ? `"${join(NATIVE, 'gradlew.bat')}" ${args}` : `./gradlew ${args}`, { cwd: NATIVE, env, stdio: 'inherit' });
};

const out = join(ROOT, 'release');
mkdirSync(out, { recursive: true });
gradle('assembleRelease');
for (const abi of ['arm64-v8a', 'armeabi-v7a', 'universal']) {
  copyFileSync(join(NATIVE, 'app', 'build', 'outputs', 'apk', 'release', `app-${abi}-release.apk`), join(out, `raitta-native-${abi}.apk`));
}
if (!process.argv.includes('--apk-only')) {
  gradle('bundleRelease assembleRelease', 'com.raitta.fi');
  copyFileSync(join(NATIVE, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab'), join(out, `raitta-native-${versionName}.aab`));
  copyFileSync(join(NATIVE, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), join(out, `raitta-native-${versionName}.apk`));
}
console.log(`Native ${versionName} (${versionCode}) in ${out}`);
