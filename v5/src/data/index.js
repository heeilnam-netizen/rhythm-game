// [소유: 캐릭터 팀] 데이터 설치: 저장된 아이디를 미리 읽고(손상·v4 가져오기 안내), 다른 팀에 모듈 노출.
import { Profiles } from './profiles.js';
import { toast } from '../core/router.js';
export { Profiles, DEFAULT_SETTINGS } from './profiles.js';
export { grantRewards } from './rewards.js';
export function installData() {
  Profiles.list();
  const issue = Profiles.loadIssue;
  if (!issue) return;
  setTimeout(() => {
    if (issue.kind === 'corrupt') toast('저장된 정보가 손상돼서 따로 보관하고 새로 시작해요. (아이디 관리에서 확인)', { kind: 'warn', ms: 6000 });
    else if (issue.kind === 'migrated') toast(`예전 게임의 아이디 ${issue.count}개를 가져왔어요.`, { kind: 'ok', ms: 4000 });
    else if (issue.kind === 'save-failed') toast('이 브라우저는 저장 공간이 꽉 찼거나 막혀 있어요. 백업 파일로 저장해 두세요.', { kind: 'warn', ms: 6000 });
  }, 800);
}
