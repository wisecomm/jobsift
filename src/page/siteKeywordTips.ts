export interface SiteKeywordTip {
  title: string
  fieldsNote: string
  summary: readonly string[]
  ordered: boolean
  steps: readonly string[]
  exampleKeywords: string
}

export const SITE_KEYWORD_TIPS: Readonly<Record<string, SiteKeywordTip>> = {
  gojobs: {
    title: '나라일터 전용 키워드 정하는 법',
    fieldsNote: '목록 정보: 제목 · 기관명 · 게시일 · 마감일',
    summary: [
      '제목으로만 검색됩니다. 지역은 기관명에 지역 이름이 있을 때만, 고용형태는 제목에 있을 때만 알 수 있습니다.',
      '나라일터 공공기관 공고 제목은 "정보통신산업진흥원 전문위원(모두의 AI 등 AX분야) 채용 공고"처럼 직무 이름 없이 기관명이나 분야만 적힌 경우가 많습니다. 공통 키워드(전산, 개발, 정보시스템 등)로는 이런 공고가 검색되지 않습니다.',
    ],
    ordered: true,
    steps: [
      '나라일터(gojobs.go.kr)에서 받고 싶은 공고의 제목을 직접 확인합니다.',
      '제목에 실제로 들어 있는 낱말(예: 정보통신, AI, 전문위원)을 나라일터 전용 키워드에 추가합니다.',
      '수집된 공고도 AI 점수가 기준 미만이면 버려집니다(위 공고는 30점으로 제외됨). 이런 분야도 받고 싶다면 "추가 내용"에 그 분야를 적거나 기준 점수를 낮춥니다.',
      '이미 점수 미달로 버려진 공고는 다시 수집해도 건너뜁니다. 키워드나 기준을 바꾼 뒤에는 초기화(수집)으로 다시 받습니다.',
    ],
    exampleKeywords: '정보통신, AI, 전문위원',
  },
  linkedin: {
    title: '링크드인 전용 키워드 정하는 법',
    fieldsNote: '목록 정보: 제목 · 회사 · 지역 · 게시일',
    summary: [
      '경력·고용형태·직무 태그가 없고 대부분 영문 공고라 한글 키워드로는 거의 검색되지 않습니다. 상세 페이지는 봇 차단이 있어 읽지 않으며, 요청 간격을 2.5초로 둡니다.',
    ],
    ordered: false,
    steps: [
      '찾는 직무를 영어로 링크드인 전용 키워드에 입력합니다. (예: 소프트웨어개발 → Software Engineer, 전산 유지보수 → IT Support, 백엔드 → Backend Developer)',
      'IT, Engineer처럼 너무 넓은 단어는 관련 없는 공고가 많이 섞이므로 직무 이름 단위로 적는 편이 좋습니다.',
      '기본 영문 키워드: Developer, Software Engineer, Systems Engineer, IT Support',
    ],
    exampleKeywords: 'Software Engineer, IT Support, Backend Developer',
  },
}

export const siteKeywordTip = (siteId: string): SiteKeywordTip | undefined => SITE_KEYWORD_TIPS[siteId]
