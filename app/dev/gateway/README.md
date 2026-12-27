# client.cjs

헤르메스 데스크톱이 게이트웨이와 말할 때 쓰는 `JsonRpcGatewayClient`다. [Hermes Agent](https://github.com/NousResearch/hermes-agent) 1.1.1(4f198968)의 `apps/shared/src/json-rpc-gateway.ts`를 고치지 않고 묶었다. MIT 라이선스(LICENSE).

다시 만들기: 그 저장소의 `apps/shared/src`에 `export {JsonRpcGatewayClient} from './json-rpc-gateway.js'` 한 줄짜리 `_athena.ts`를 두고, 아테나 폴더에서

```
npx esbuild <헤르메스>/apps/shared/src/_athena.ts --bundle --format=cjs --platform=neutral --target=node22 --charset=utf8 --outfile=app/dev/gateway/client.cjs
```
