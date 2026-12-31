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
  alio: {
    title: '잡알리오 전용 키워드 정하는 법',
    fieldsNote: '목록 정보: 제목 · 기관명 · 지역 · 고용형태 · 등록일 · 마감일',
    summary: [
      '진행중인 공고를 제목으로만 검색합니다. 근무지가 "서울 외 15"처럼 줄여 나온 공고는 지역을 알 수 없는 것으로 보고 지역 필터에서 빼지 않습니다.',
    ],
    ordered: false,
    steps: [
      '"제2차 직원 채용 공고"처럼 직무 이름이 없는 제목이 많습니다. 받고 싶은 공고의 제목을 잡알리오에서 직접 확인하고, 제목에 실제로 들어 있는 낱말을 입력합니다.',
      '비정규직 공고는 제목에 고용형태가 적힌 경우가 많아 "기간제", "계약직", "대체인력"으로 찾을 수 있습니다. 직무와 상관없이 보려면 조건 설정의 "추가 내용"에도 비정규직 공고를 원한다고 적어야 AI 점수에서 덜 빠집니다.',
      'IT 직무를 찾는다면 "전산", "개발", "정보보안"처럼 짧은 낱말을 씁니다. "개발자", "소프트웨어"는 제목에 거의 나오지 않습니다.',
    ],
    exampleKeywords: '기간제, 계약직, 비정규직, 대체인력, 임시직, 위촉, 촉탁',
  },
  work24: {
    title: '고용24 전용 키워드 정하는 법',
    fieldsNote: '목록 정보: 제목 · 회사 · 지역 · 경력 · 등록일 · 마감일',
    summary: [
      '고용24에 직접 등록된 공고만 제목으로 검색합니다. 다른 채용 사이트에서 넘어온 공고는 받지 않습니다. 고용형태는 제목에 있을 때만 알 수 있습니다.',
    ],
    ordered: false,
    steps: [
      '"전산"은 전산입력·사무보조 공고가, "IT"·"디지털"·"네트워크"는 관련 없는 공고가 많이 섞입니다. "개발자", "시스템 엔지니어"처럼 직무 이름으로 적는 편이 좋습니다.',
    ],
    exampleKeywords: '개발자, 소프트웨어, 시스템 엔지니어, 서버, 정보보안',
  },
}

export const siteKeywordTip = (siteId: string): SiteKeywordTip | undefined => SITE_KEYWORD_TIPS[siteId]
