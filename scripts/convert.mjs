import {createHash, randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs, isDeepStrictEqual} from 'node:util';

const defaultAssets = fileURLToPath(new URL('../assets/', import.meta.url));
const supportedVersion = /^6\.20\d{6}\.[1-9]\d{0,2}$/;
const versionDeclaration = /^(\s*let localVersion\s*=\s*')(6\.20\d{6}\.[1-9]\d{0,2})(';)/m;
const contentVersion = /params\.version = '(6\.20\d{6}\.[1-9]\d{0,2})';/g;
const ignored = new Set(['lastUpdateTime', 'respondTime', 'bookSourceComment', 'customOrder', 'weight']);
const host = 'https://v1.vossc.com';
const title = '📚书山聚合 · 小说';
const sha256 = value => createHash('sha256').update(value).digest('hex');

function sorted(value) {
    if (Array.isArray(value)) return value.map(sorted);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]));
}

export function inspectOriginal(raw, manifest = {}) {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const original = list[0];
    const version = typeof original?.jsLib === 'string' ? original.jsLib.match(versionDeclaration)?.[2] : null;
    if (list.length !== 1 || !version || original.bookSourceUrl !== '书山聚合'
        || !original.ruleSearch || !original.ruleToc || !original.ruleContent) {
        throw new Error('需要单个书山聚合阅读 3.0 书源和可识别的版本号。');
    }
    const rules = Object.fromEntries(Object.entries(original).filter(([key]) => !ignored.has(key)));
    rules.jsLib = original.jsLib.replace(versionDeclaration, '$1<release-version>$3');
    const digest = sha256(JSON.stringify(sorted(rules)));
    const compareVersions = (a, b) => a.localeCompare(b, 'en', {numeric:true});
    const baseline = Object.keys(manifest).filter(key =>
        supportedVersion.test(key) && compareVersions(key, version) <= 0 && manifest[key].digest === digest
    ).sort(compareVersions).at(-1);
    return {version, digest, baseline, rules};
}

function changedPaths(before, after, parent = '') {
    if (isDeepStrictEqual(before, after)) return [];
    if (!before || !after || typeof before !== 'object' || typeof after !== 'object'
        || Array.isArray(before) || Array.isArray(after)) return [parent];
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key =>
        changedPaths(before[key], after[key], parent ? parent + '.' + key : key));
}

function verifyPortable(rule) {
    if (rule.host !== host || rule.type !== 1 || !rule.ruleSearch?.url || !rule.ruleSearch?.bookList
        || !rule.ruleBookInfo?.response || !rule.ruleChapter?.chapterList || !rule.ruleContent?.contents
        || !rule.ruleFinder?.length || !Array.isArray(rule.openParams)
        || rule.openParams.some(p => p.value || p.defaultValue && p.key === 'shushanToken')
        || Object.values(rule.cookies || {}).some(Boolean) || Object.values(rule.header || {}).some(Boolean)
        || typeof rule.loginUrl !== 'string' || /shushan-one-click-update|shushan-phone-update/.test(rule.loginUrl)
        || rule.password) {
        throw new Error('模板包含本机设置，或缺少小说源必需规则。');
    }
}

async function prepareRule({version, baseline}, assets) {
    if (!baseline) throw new Error('没有匹配的本地模板。请用 --assets 指向本地适配模板，或运行 inspect --against 后迁移。');
    const template = JSON.parse(await fs.readFile(join(assets, baseline + '.mrs.json'), 'utf8'));
    verifyPortable(template);
    const versions = [...template.publicJavascript.matchAll(contentVersion)];
    if (versions.length !== 1 || versions[0][1] !== baseline) throw new Error('模板中的请求版本与清单不一致。');
    if (version === baseline) return template;
    return {
        ...template, version: template.version + 1,
        remarks: template.remarks.replaceAll(baseline, version),
        loginUrl: template.loginUrl.replaceAll(baseline, version),
        publicJavascript: template.publicJavascript.replace(contentVersion, "params.version = '" + version + "';")
    };
}

export function appClient(origin) {
    const address = new URL(origin);
    const [a, b] = address.hostname.split('.').map(Number);
    const privateAddress = /^\d+\.\d+\.\d+\.\d+$/.test(address.hostname) &&
        (a === 10 || a === 127 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31);
    if (address.protocol !== 'http:' || address.origin !== origin
        || !privateAddress && !['localhost', '[::1]'].includes(address.hostname)) {
        throw new Error('请使用「电脑写源」显示的本机或局域网 HTTP 地址，例如 http://192.168.1.50:8080。');
    }
    return async (route, fields = {}, timeout = 15000) => {
        const response = await fetch(address.origin + '/api/site/' + route, {
            method:'POST', body:new URLSearchParams(fields),
            redirect:'error', signal:AbortSignal.timeout(timeout)
        }).catch(() => { throw new Error(route + ' 无法连接用心读书。'); });
        if (!response.ok) throw new Error(route + ' HTTP ' + response.status);
        const reply = await response.json();
        if (String(reply.code) !== '200') throw new Error(route + ' 接口未成功，错误码 ' + (Number(reply.code) || '未知'));
        return reply.data;
    };
}

function readRule(data) {
    const load = value => typeof value === 'string' ? JSON.parse(value) : value;
    const rule = load(data?.siteJson ?? data?.ruleData ?? data);
    return rule?.ruleSearch ? rule : load(rule?.ruleData);
}

export async function exportNative(rule, call) {
    verifyPortable(rule);
    const initial = await call('list', {keyword:'书山聚合'});
    const ids = new Set(initial.map(row => String(row.id)));
    const siteName = title + '（便携版）';
    if (initial.some(row => row.siteName === siteName)) {
        throw new Error('手机中已有同名便携版。可换一个开启「电脑写源」的 App 实例导出。');
    }
    const siteIdent = randomBytes(16).toString('hex');
    let savedId;
    const findCopy = async () => {
        const rows = await call('list', {keyword:'书山聚合'});
        return rows.find(row => row.siteName === siteName && !ids.has(String(row.id)) &&
            (row.siteIdent === siteIdent || String(row.id) === savedId));
    };
    let copy;
    let bytes;
    try {
        const saved = await call('save', {
            siteJson:JSON.stringify({...rule, siteName, siteIdent}), status:'1', finderStatus:'1', remarks:rule.remarks
        });
        savedId = saved?.id == null ? undefined : String(saved.id);
        copy = await findCopy();
        if (!copy || savedId && savedId !== String(copy.id)) throw new Error('无法确认独立的待导出记录。');
        const readback = readRule(await call('info', {id:String(copy.id)}));
        verifyPortable(readback);
        if (readback.publicJavascript !== rule.publicJavascript || readback.loginUrl !== rule.loginUrl
            || !isDeepStrictEqual(readback.ruleFinder.map(entry => entry.uuid), rule.ruleFinder.map(entry => entry.uuid))) {
            throw new Error('导出前回读的规则与模板不一致。');
        }
        const result = await call('export', {id:String(copy.id)});
        if (result.count !== 1 || result.missingIds?.length || !/\.mrs$/i.test(result.fileName || '')
            || typeof result.base64 !== 'string') throw new Error('App 未返回当前格式的单书源 .mrs。');
        bytes = Buffer.from(result.base64, 'base64');
        if (!bytes.length || bytes.length !== Number(result.size)) throw new Error('导出包长度不匹配。');
    } finally {
        try {
            copy ??= await findCopy();
            if (copy) {
                await call('delete', {id:String(copy.id)});
                if (await findCopy()) throw new Error('临时副本仍存在。');
            }
        } catch (error) {
            throw new Error('无法确认本次创建的「' + siteName + '」临时副本已经清理。请检查电脑写源连接。', {cause:error});
        }
    }
    return bytes;
}

async function writeNew(output, bytes) {
    await fs.writeFile(output, bytes, {flag:'wx'});
    if (sha256(await fs.readFile(output)) !== sha256(bytes)) throw new Error('写入后校验失败。');
}

async function main() {
    const {positionals:[command, input], values} = parseArgs({
        allowPositionals:true,
        options:{app:{type:'string'}, out:{type:'string'}, against:{type:'string'}, assets:{type:'string'}}
    });
    if (!['inspect', 'prepare', 'convert'].includes(command) || !input) {
        throw new Error('用法：node convert.mjs inspect|prepare|convert <原版.json> [--against 旧版.json] [--assets 本地模板目录] [--app http://局域网地址:8080] [--out 输出文件]');
    }
    const assets = values.assets ? resolve(values.assets) : defaultAssets;
    const manifest = await fs.readFile(join(assets, 'versions.json'), 'utf8').then(JSON.parse, error => {
        if (error.code !== 'ENOENT') throw error;
        return {};
    });
    const inspected = inspectOriginal(await fs.readFile(input, 'utf8'), manifest);
    const {version, digest, baseline} = inspected;
    if (command === 'inspect') {
        const previous = values.against ? inspectOriginal(await fs.readFile(values.against, 'utf8'), manifest) : null;
        console.log(JSON.stringify({
            version, digest, baseline:baseline ?? null,
            nativeBundled:baseline === version && Boolean(manifest[version].nativeSha256),
            changedRules:previous ? changedPaths(previous.rules, inspected.rules) : undefined
        }, null, 2));
        return;
    }
    const rule = await prepareRule(inspected, assets);
    const suffix = command === 'prepare' ? 'mrs.json' : 'mrs';
    const output = resolve(values.out ?? ('书山聚合-小说-v' + version + '.' + suffix));
    if (!output.toLowerCase().endsWith('.' + suffix)) throw new Error('输出文件扩展名应为 .' + suffix);
    const exists = await fs.stat(output).then(() => true, e => { if (e.code !== 'ENOENT') throw e; return false; });
    if (exists) throw new Error('输出文件已存在，请换一个 --out 路径。');
    let bytes;
    let method;
    if (command === 'prepare') {
        bytes = Buffer.from(JSON.stringify(rule, null, 2) + '\n');
        method = 'mrs-json';
    } else if (values.app) {
        bytes = await exportNative(rule, appClient(values.app));
        method = 'app-export';
    } else if (baseline === version && manifest[version].nativeSha256) {
        bytes = await fs.readFile(join(assets, version + '.mrs'));
        if (sha256(bytes) !== manifest[version].nativeSha256) throw new Error('内置原生包校验失败。');
        method = 'verified-bundled-export';
    } else {
        throw new Error('这个版本需要通过 --app 指定可访问的「电脑写源」地址生成原生 .mrs。');
    }
    await writeNew(output, bytes);
    console.log(JSON.stringify({version, method, output, bytes:bytes.length, sha256:sha256(bytes)}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
