# CAD 디딤돌

**바로 써 보기: https://choiwoojin1162.github.io/cad-didimdol/** (PC 크롬·엣지 권장, 설치 없음)

CAD를 처음 배우는 사람이 Inventor로 넘어가기 전에 "스케치 → 치수 → 입체 → 도면 읽기" 순서를 웹에서 연습하는 도구입니다.
내 컴퓨터에서 돌리려면 `start.bat`을 더블클릭하세요. 서버가 켜지고 http://localhost:5180 이 열립니다 (Node.js 필요).

## 할 수 있는 것

| 묶음 | 기능 |
|---|---|
| 스케치 | 선, 사각형, 원, 호 3가지, 다각형, 슬롯, 자르기, 연장, 모깎기, 간격띄우기, 대칭, 보조선, 형상 투영 |
| 구속과 치수 | 일치, 평행, 직각, 접선, 동심, 같은 길이, 대칭 등 12가지. 확정되지 않은 선은 보라색, 확정되면 검은색 |
| 입체 | 돌출, 회전, 잘라내기, 스윕, 로프트, 구멍(자리파기, 접시), 모깎기, 모따기, 쉘, 패턴, 미러, 작업평면 |
| 설계 변경 | 모형 트리에서 앞 작업을 고치면 뒤가 따라 바뀜. 매개변수와 식, 순서 바꾸기, 억제, 부품 끝, 만든 과정 재생 |
| 도면 | 세 방향 도면, 단면도 A-A, 치수가 붙은 입체 도면, 표제란 |
| 조립 | 삽입, 메이트, 플러시, 간섭 검사. 직접 만든 부품도 조립 |
| 과제 | 레벨 1~15에 3개씩 부품 45개, 설계 변경 1개, 조립 2개. 레벨 15가 졸업 과제 |
| 채점 | 크기, 부피, 겉넓이, 위치를 코드로 비교. Inventor에서 만든 STEP 파일도 비교 |

## AI 코치

다 만들면 만든 순서를 카드로 돌아보고 더 빠른 방법을 보여 줍니다. 100점 가운데 85점부터 다음 레벨로 가고, 그보다 낮으면 비슷한 과제를 한 번 더 합니다. AI 점수를 받지 못하면 빠르기 60점 가운데 51점부터입니다.
공개 주소에서는 `server/public.mjs`가 Claude API로 답합니다. 하루와 한 달 비용 한도를 넘으면 AI만 쉬고 채점, 레벨, 단계 비교는 그대로 됩니다. 질문과 작업 내용은 서버에 기록하지 않습니다.
`start.bat`으로 연 PC에서는 로그인된 [Claude Code](https://claude.com/claude-code)를 부릅니다.
서버에 올리기: `server/` 파일을 `~/cad-coach/app`에 복사하고 `bash setup.sh <주소>` (키는 서버의 `/etc/cad-coach.env`에만 둡니다)

- 과정 기록과 점수(빠르기 60 + AI가 보는 과정 40): `src/journal.ts` / 미리 만든 빠른 풀이: `src/tasks*.ts`의 `fast`
- 규칙: `src/level.ts` / AI와 주고받는 자료: `src/coach.ts` / 화면: `src/Coach.tsx` / AI 연결: `server/coach.mjs`
- 시험: `node scripts/check-levels.mjs`(과제와 규칙), `node scripts/check-compare.mjs`(중간 모형으로 단계 비교), `node scripts/check-coach.mjs`(화면 흐름, 가짜 AI), `REAL=1`을 붙이면 실제 AI

아직 없는 것: 로그인, 서버 저장, 비스듬한 면 위의 스케치, 실제 나사산 모양, 기하 공차.

## 코드 안내

- 과제: `src/tasks.ts`, `src/tasks-a.ts`(레벨 1~9), `src/tasks-b.ts`(레벨 11~15), 조립 과제: `src/assembly.ts`. 과제를 고치면 `npm run thumbs`로 과제 모음 그림을 다시 만듭니다.
- 형상 계산과 채점: `src/kernel.ts`, 구속 계산: `src/sketch/solve.ts`, 도면: `src/Drawing.tsx`, `src/project.ts`
- 시험: `npm test`(계산), `node scripts/check-ui.mjs`(서버를 켠 상태, 크롬 필요. 과제를 마우스로 만들어 보고 보이는 버튼을 전부 눌러 봅니다)

`main`에 올리면 시험을 통과한 뒤 자동으로 배포됩니다.

형상 계산에는 [replicad](https://github.com/sgenoud/replicad)(MIT)와 OpenCascade.js(LGPL-2.1)를 씁니다. 구속 계산은 직접 만들었고, 시험할 때만 PlaneGCS(LGPL)와 답을 비교합니다.
