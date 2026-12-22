# CAD 디딤돌 MVP

**바로 써 보기: https://choiwoojin1162.github.io/cad-didimdol/** (PC 크롬·엣지 권장, 설치 없음)

내 컴퓨터에서 돌리려면 `start.bat`을 더블클릭하면 서버가 켜지고 http://localhost:5180 이 열립니다 (Node.js 필요).

- 있는 것: 스케치(선·사각형·원·다각형·슬롯), 치수 확정(보라 → 검정), 면 위에 스케치, 돌출·잘라내기·회전, 구멍(자리파기 포함), 쉘, 모깎기·모따기, 패턴, 대칭, 3면도, 조립(삽입·메이트·플러시, 직접 만든 부품, 간섭 검사), 실행 취소, 과제 16개, 코드 채점, STEP 저장·비교, 조작 기록(JSON)
- 없는 것: AI 코치, 로그인, 서버 저장, 호, 평행·접선 같은 구속
- 과제 추가: `src/tasks.ts` · 조립 과제: `src/assembly.ts` · 치수 확정 규칙: `src/dims.ts` · 형상 계산과 채점: `src/kernel.ts` · 오류 문구: `src/messages.ts`
- 시험: `node scripts/check-kernel.mjs`, `node scripts/check-ui.mjs`(서버를 켠 상태, 크롬 필요. 여러 상태에서 보이는 버튼을 전부 눌러 봅니다)

`main`에 올리면 시험을 통과한 뒤 자동으로 배포됩니다.

형상 계산에는 [replicad](https://github.com/sgenoud/replicad)와 OpenCascade.js(LGPL-2.1)를 씁니다.
