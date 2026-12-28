# tag-ontology CLI

> **규격: `schemaVersion` 1.** JSON 필드, 문제 코드, 종료 코드는 아래 규칙에 따라 버전을 관리합니다. 호환되지 않는 JSON 변경에는 새 스키마 버전이 필요하고, 필드 추가에는 필요하지 않습니다. 규격이 바뀌면 코드보다 이 문서를 먼저 고칩니다.

`tag-ontology`는 볼트의 Markdown 노트를 기준으로 태그 사전(`Tag-Dictionary.json`)을 검사하고, 조회하고, 편집합니다. [Obsidian 플러그인](https://github.com/tag-ontology/obsidian-tag-ontology)이 이 패키지를 사용하므로 규칙도 같습니다.

```sh
npx tag-ontology <command> [arguments] [options]
```

| 명령 | 하는 일 | 쓰는 대상 |
| --- | --- | --- |
| [`check`](#check) | 사전을 검증하고 오류와 경고를 보고합니다 | 없음 |
| [`scan [paths…]`](#scan) | 노트의 프론트매터, 태그, 본문 태그, 제목, 링크를 읽습니다 | 없음 |
| [`usage [paths…]`](#usage) | 노트의 태그를 사전과 비교합니다 | 없음 |
| [`show <tag>`](#show) | 태그 하나의 계층 위치, 노트, 편집용 초안을 보여 줍니다 | 없음 |
| [`suggest <term>`](#suggest) | 일치하는 태그를 제안합니다 | 없음 |
| [`subset <tag…>`](#subset) | 선택한 태그와 상위 조상을 사전 형식으로 출력합니다 | 없음 |
| [`plan <changes.json>`](#plan) | 변경을 메모리에서 적용하고 결과를 보고합니다 | 없음 |
| [`apply <changes.json> --base <hash>`](#apply) | 사전이 그대로이면 `plan`의 결과를 씁니다 | 사전 |
| [`search-tags [words…]`](#search-tags) | 이름, 별칭, 설명으로 태그를 찾습니다 *(실험 기능)* | 없음 |
| [`search-docs`](#search-docs) | 프론트매터의 조건으로 노트를 찾습니다 *(실험 기능)* | 없음 |

`--json` 출력, 문제 코드, 종료 코드만 규격으로 보장합니다. `--json` 없이 출력하는 텍스트는 사람을 위한 것이며 어떤 릴리스에서든 바뀔 수 있습니다.

## 옵션

| 옵션 | 명령 | 의미 |
| --- | --- | --- |
| `--root <dir>` | 전체 | 볼트 폴더. 기본값은 현재 디렉터리입니다. |
| `--dictionary <file>` | `scan`을 제외한 전체 | 사전 파일. 절대 경로가 아니면 `--root` 기준입니다. 지정하지 않으면 `tow/tag-dictionary.json`, `.tow/tag-dictionary.json`, `Tag-Dictionary.json` 순서로 찾아 처음 나온 파일을 씁니다. 이 공통 순서는 0.3.0에서 도입했으며 이전 기본값은 `Tag-Dictionary.json`이었습니다. |
| `--exclude <glob>` | `scan`, `usage`, `show`, `search-tags`, `search-docs` | 노트를 건너뜁니다. 여러 번 쓸 수 있습니다. [노트](#노트)를 참고하세요. |
| `--tags-file <file>` | `scan`, `usage`, `show`, `search-tags`, `search-docs` | 노트 경로를 `{ "tags": string[] }`에 연결하는 JSON 객체. 여러 번 쓸 수 있습니다. 절대 경로가 아니면 `--root` 기준입니다. |
| `--names <rule>` | `scan`을 제외한 전체 | 경고에 쓸 태그 이름 규칙. `obsidian`(기본값) 또는 `kebab`입니다. [`name-format`](#문제-코드)을 참고하세요. |
| `--limit <n>` | `suggest`, `search-tags`, `search-docs` | 최대 결과 수. 양의 정수이며 기본값은 10입니다. |
| `--offset <n>` | `search-tags`, `search-docs` | 건너뛸 결과 수. 기본값은 0입니다. |
| `--depth <n>` | `search-tags`, `search-docs` | 태그에 함께 포함할 하위 태그의 단계 수. 기본값은 전체입니다. |
| `--tags`, `--about`, `--title`, `--where`, `--path`, `--body` | `search-docs` | [검색 조건](#search-docs)입니다. |
| `--files <file>` | `search-tags`, `search-docs` | 이 파일에 적힌 노트만 읽습니다. `--root` 기준 경로의 JSON 목록입니다. `-`를 주면 표준 입력에서 목록을 읽습니다. Git이 무시하지 않는 노트처럼, 읽어도 되는 노트를 호출하는 쪽에서 정할 때 씁니다. |
| `--no-next` | `search-docs` | `next`를 비워 둡니다. |
| `--strict` | `check`, `usage`, `plan`, `apply` | 경고와 `usage`에서 찾은 항목을 실패로 처리합니다(종료 코드 1). |
| `--json` | 전체 | 표준 출력에 JSON 문서 하나를 출력합니다. [JSON 출력](#json-출력)을 참고하세요. |
| `--help`, `--version` | — | 도움말이나 버전을 출력하고 0으로 종료합니다. |

인자로 준 경로는 `--root` 기준이며 그 안에 있어야 합니다.

## 노트

노트는 `--root` 아래의 `.md` 파일입니다. CLI는 다음을 건너뜁니다.

- 경로의 일부가 `.`으로 시작하는 파일(`.obsidian`, `.trash`, `.git`). 플러그인과 같은 규칙입니다.
- 자신의 경로나 상위 폴더의 경로가 `--exclude` glob과 일치하는 노트. glob은 `--root` 기준 경로와 비교하며 구분자는 `/`입니다. `*`와 `?`는 경로 한 단계 안에서만 일치하고 `**`는 여러 단계에 걸쳐 일치합니다. `--exclude 99_Etc`는 그 폴더를, `--exclude '**/archive'`는 모든 `archive` 폴더를 건너뜁니다.
- 심볼릭 링크(따라가지 않습니다).

어떤 폴더에 노트가 있는지 같은 볼트 관례는 내장되어 있지 않으므로 `--exclude`로 전달하세요.

여러 번 쓸 수 있는 `--tags-file`의 오버레이 태그는 `scan`, `usage`, `show`의 세 번째 태그 출처입니다. 각 파일은 볼트 기준 노트 경로(구분자 `/`)를 문자열 목록 `tags`가 있는 객체에 연결합니다. 이 태그는 프론트매터 태그와 똑같이 정규화하며, 노트에 이미 태그가 있어도 적용합니다. 절대 경로, 역슬래시, `--root` 밖의 경로는 거부합니다. 키 앞의 `./`는 한 번만 제거하고, 그 뒤 경로에 빈 단계나 `.`, `..` 단계가 있으면 안 됩니다. 키는 대소문자까지 정확히 비교합니다. 대소문자까지 같은 파일이 없는 키에는 `overlay-missing-note` 경고가 나옵니다. 파일이 있지만 제외되었거나, 숨겨졌거나, `.md`가 아니거나, 심볼릭 링크이거나, 스캔한 경로 밖이면 조용히 무시합니다. 여러 파일에 같은 경로의 태그가 있으면 파일 순서대로 합치고 중복을 없앱니다.

CLI가 노트에서 읽는 내용은 플러그인이 보는 것과 같은 Obsidian 1.14.5의 메타데이터 캐시를 따릅니다.

- **프론트매터**: 노트는 정확히 `---`와 줄바꿈으로 시작해야 합니다(그 앞의 바이트 순서 표시는 버립니다). 블록은 `---`로 시작하는 다음 줄에서 끝납니다. 줄 끝을 먼저 `\n`으로 통일하므로 CRLF도 됩니다. Obsidian처럼 `yaml` 패키지로 파싱합니다. YAML 1.2이므로 날짜와 `yes`/`no`는 문자열로 남고 키가 반복되면 오류입니다. 블록이 비었거나, 매핑이 아니거나, 파싱되지 않으면 프론트매터가 없는 것으로 봅니다(뒤의 두 경우에는 `invalid-frontmatter` 경고). 순환 YAML 별칭처럼 JSON으로 표현할 수 없는 매핑도 `frontmatter: null`과 같은 경고가 나옵니다. 이때도 태그는 읽고 스캔을 계속합니다.
- **태그**(`tags`): 이름이 `tags`인 첫 프론트매터 키의 값입니다. 키의 대소문자는 가리지 않으며 `tag`는 읽지 않습니다. 문자열은 태그 하나로 보고(쉼표로 나누지 않음), 목록은 문자열 항목만 사용합니다(숫자는 버림). 빈 항목과 공백이 있는 항목을 버린 뒤 앞뒤 공백과 맨 앞의 `#` 하나를 제거합니다. 순서와 중복은 유지합니다.
- **본문 태그**(`bodyTags`): `#` 뒤에 공백, `-`·`_`·`/`를 제외한 ASCII 문장 부호, 유니코드 문장 부호 영역(U+2000–206F, U+2E00–2E7F)이 아닌 글자가 이어진 것입니다. 모든 문자 체계의 글자, 숫자, 이모지, 중첩 태그(`a/b`)를 쓸 수 있습니다. 숫자만 있는 `#1984`는 태그가 아닙니다.
  - `#`은 인라인 텍스트 조각의 시작에 있어야 합니다. 줄의 시작이거나 공백, 인라인 코드, `[[위키링크]]`, HTML 태그, 링크의 `[`, 표 칸의 `|` 뒤여야 합니다. 닫힌 강조, 취소선, 하이라이트를 여는 `*`, `_`, `~`, `=` 뒤도 됩니다(`**#tag**`, `_#tag_`는 `tag`가 됨).
  - 펜스 코드(목록 항목이나 인용 안에 있으면 그것과 함께 끝남), 들여쓴 코드, `$$` 수식 블록, `$…$` 인라인 수식과 인라인 코드(둘 다 문단의 여러 줄에 걸칠 수 있음), HTML 주석과 HTML 블록, `[[…]]`, 이미지 안에서는 세지 않습니다.
  - `%%` 주석 안의 태그는 Obsidian처럼 셉니다. 여러 줄에 걸친 `%%` 주석에는 제목과 코드가 없으며, 다음 `%%`나 노트의 끝까지 이어집니다.
- **제목**: 노트의 최상위 제목입니다. 목록, 인용, 코드, HTML, `%%` 주석 안의 제목은 제외합니다. ATX 제목은 `#`부터 `######`까지와 공백으로 시작하며 닫는 `#`은 제거합니다. setext 제목은 한 줄짜리 문단에 `===`나 `---`로 밑줄을 친 것입니다. 텍스트는 서식 기호까지 쓰인 그대로입니다.
- **링크**(`links`): 노트 본문의 위키링크(`[[target]]`, `[[target#heading|alias]]`), 임베드(`![[target]]`), 상대 Markdown 링크(`[label](target.md#heading "title")`)입니다. 위키링크와 임베드에서는 `|`(Obsidian 표 칸처럼 바로 앞에 `\`가 있으면 그것까지)나 `#`부터 뒤를 버리고 대상의 앞뒤 공백을 제거합니다. `[[#heading]]`처럼 대상이 비면 무시합니다. Markdown 링크(이미지 임베드 `![alt](…)` 제외)에서는 URI 스킴이 있거나 `#`, `/`로 시작하는 대상을 무시하고, `#…`를 버리고, 경로를 URL 디코딩합니다(실패하면 원래 경로 유지). `.md`로 끝나지 않는 대상은 무시하며 이때 대소문자는 가리지 않습니다. 펜스 코드와 들여쓴 코드, 인라인 코드, `$$` 수식 블록, `$…$` 인라인 수식, HTML 블록과 주석, 한 줄이나 여러 줄의 `%%` 주석 안에서는 세지 않습니다. 대상은 처음 나온 순서대로 한 번씩만 남깁니다.
  - 라이브러리의 `resolveLink(paths, from, target)`는 대상을 노트 경로 하나로 해석합니다. 빈 대상은 `null`입니다. `.md`가 없으면 붙여서도 시도하며, 정확한 대상을 먼저 봅니다. `./`나 `../`로 시작하는 대상은 `from`의 폴더 기준 경로만 시도합니다. 나머지는 볼트 기준, 폴더 기준 순서로 시도하고, 정규화하면 볼트 루트 밖으로 나가는 경로는 건너뛰며 `paths`와 대소문자까지 정확히 비교합니다. 정확히 일치하는 경로가 없고 대상이 `./`나 `../`로 시작하지 않으면, 경로 전체나 `/` 뒤가 `<target>.md`와 일치하는(대소문자 무시) `paths` 중 가장 짧은 것을 고릅니다. 길이가 같으면 코드 단위 순서로 정합니다.
  - Obsidian과 다른 점: 프론트매터 속성 안의 링크는 읽지 않습니다. `.md`로 끝나지 않는 Markdown 링크 대상(첨부 파일)은 무시합니다. `<path with spaces.md>`처럼 꺾쇠로 감싼 Markdown 경로는 지원하지 않습니다. `resolveLink`는 Obsidian의 "새 링크 형식" 설정과 관계없이 항상 위 순서를 씁니다.

Obsidian은 옛 버전 remark로 Markdown 전체를 파싱합니다. CLI는 블록을 읽고 각 블록의 인라인 텍스트를 읽는데, 태그와 제목은 구조 중 이 부분에 달려 있습니다. Obsidian 1.14.5의 worker가 만드는 메타데이터 캐시와 비교한 결과, 시험한 두 볼트의 모든 노트(681개)와 위의 예시에서 일치했습니다. 닫히지 않거나 중첩된 구문으로 만든 무작위 노트에서는 아직 약 2%가 다르며, 예를 들어 Obsidian이 여러 줄에 걸쳐 강조를 짝지을 때 그렇습니다.

노트 태그와 사전 태그는 대소문자를 무시한 이름이 같으면 **일치**합니다. Obsidian이 `#Python`과 `#python`을 하나의 태그로 다루기 때문입니다. 별칭은 일치로 보지 않습니다. Obsidian은 별칭을 모르므로 별칭을 붙인 노트는 그 태그로 찾을 수 없습니다.

## 종료 코드

| 코드 | 의미 | `--json`일 때 표준 출력 |
| --- | --- | --- |
| 0 | 성공. | 결과 |
| 1 | 문제 발견. `issues`에 오류가 있거나, `--strict`일 때 경고 또는 `usage`에서 찾은 항목이 있습니다. `apply`는 아무것도 쓰지 않았습니다. | 결과 |
| 2 | 잘못된 사용. 모르는 명령이나 옵션, 빠졌거나 남는 인자, 읽을 수 없는 파일(형식이 잘못되었거나 읽을 수 없는 `--tags-file` 포함), 올바른 JSON이 아니거나 [정해진 형식](#변경-파일)이 아닌 변경 파일, `show`, `subset`, `search-docs`에 준 모르는 태그, `search-docs`가 읽을 수 없는 조건, 태그 없이 실행한 `subset`입니다. | 비어 있음. 메시지는 표준 오류에 출력 |
| 3 | 충돌. 사전의 해시가 `apply`에 준 `--base`와 다릅니다. 아무것도 쓰지 않았습니다. | `conflict`를 포함한 결과 |
| 70 | 내부 오류, 즉 버그입니다. 표준 출력을 믿지 마세요. | 정해지지 않음 |

사전 파일이 있지만 올바른 JSON이 아닌 것은 잘못된 사용이 아닙니다. [`invalid-dictionary`](#문제-코드) 문제로 보고하고 1로 종료합니다.

## JSON 출력

`--json`을 쓰면 표준 출력에는 줄바꿈으로 끝나는 UTF-8 JSON 문서 하나만 나옵니다. 모든 문서에는 다음 필드가 있습니다.

```json
{
  "schemaVersion": 1,
  "command": "check",
  "ok": true,
  "issues": []
}
```

- `schemaVersion`: 이 규격의 버전입니다. 필드를 없애거나 이름을 바꾸거나 의미를 바꾸면 올라갑니다. 필드, 문제 코드, 명령을 추가할 때는 바뀌지 않으므로 읽는 쪽은 모르는 필드를 무시해야 합니다.
- `ok`: 종료 코드가 0일 때만 `true`입니다.
- `issues`: 발견한 문제입니다. 오류가 경고보다 먼저 나오고, 그다음 `tag`, `path`, `code`, `target` 순으로 정렬합니다.
- 경로는 `--root` 기준이며 구분자는 `/`입니다.
- 해시는 `sha256:` 뒤에 사전 파일 바이트의 SHA-256을 소문자 16진수로 붙인 것입니다.

### 문제

```json
{ "code": "unknown-reference", "severity": "error", "tag": "dropout", "field": "broader", "target": "deep-learnin", "message": "dropout.broader: unknown tag deep-learnin" }
```

| 필드 | 타입 | 나타나는 경우 |
| --- | --- | --- |
| `code` | string | 항상. [문제 코드](#문제-코드) 중 하나 |
| `severity` | `"error"` 또는 `"warning"` | 항상. 코드마다 고정 |
| `tag` | string | 문제가 있는 사전 항목 |
| `field` | `"description"`, `"aliases"`, `"broader"`, `"related"`, `"facet"` | 관련된 항목 필드 |
| `target` | string | 관련된 다른 태그나 이름 |
| `path` | string | 문제가 있는 노트 |
| `change` | number | `plan`/`apply`: 변경 파일 안에서 해당 변경의 순번 |
| `message` | string | 항상. 사람을 위한 글이며 바뀔 수 있음 |

라이브러리에서도 같은 객체가 나옵니다. `tag-ontology`의 `validate(raw, { names })`가 이미 정렬된 목록을 돌려줍니다.

### 문제 코드

**오류**는 플러그인이 사전을 열지 못하게 하는 문제입니다. 나머지는 모두 **경고**이며 `--strict`일 때만 실패로 처리합니다.

| 코드 | 심각도 | 발생하는 경우 | 필드 |
| --- | --- | --- | --- |
| `invalid-dictionary` | 오류 | 파일이 올바른 JSON이 아니거나 JSON 객체가 아닙니다. | — |
| `invalid-entry` | 오류 | 항목이 문자열 `description`을 가진 객체가 아닙니다. | `tag` |
| `invalid-field` | 오류 | `aliases`, `broader`, `related`가 문자열 배열이 아니거나 `facet`이 문자열이 아닙니다. | `tag`, `field` |
| `unknown-reference` | 오류 | `broader`나 `related`에 사전에 없는 태그가 있습니다. | `tag`, `field`, `target` |
| `self-reference` | 오류 | 태그가 자신의 `broader`나 `related`에 들어 있습니다. | `tag`, `field` |
| `broader-cycle` | 오류 | 태그에서 `broader`를 따라가면 자신으로 돌아옵니다. 순환에 속한 태그마다 문제가 하나씩 나옵니다. 순환 아래의 태그에는 나오지 않으며, 자신을 직접 가리키는 태그는 `self-reference`입니다. | `tag` |
| `invalid-change` | 오류 | `plan`/`apply`(이 명령들과 함께 추가됨): 변경이 사전에 없는 태그를 가리키거나, 추가하거나 바꾸려는 이름이 이미 쓰이고 있거나(대소문자 무시) 올바른 Obsidian 태그가 아닙니다. | `change`, `tag` |
| `empty-description` | 경고 | 설명이 비었거나 공백뿐입니다. | `tag`, `field` |
| `invalid-name` | 경고 | 태그 이름이 올바른 Obsidian 태그가 아닙니다. 비었거나, 공백이 있거나, 글자·숫자·`_`·`-`·`/` 이외의 문자가 있거나, 숫자뿐입니다. | `tag` |
| `name-format` | 경고 | `--names kebab`일 때, Obsidian이 허용하는 이름에만 적용합니다. 소문자와 숫자를 하이픈 하나로 이은 이름(`[a-z0-9]+(-[a-z0-9]+)*`)이 아닙니다. | `tag` |
| `name-collision` | 경고 | 사전의 태그 이름이나 별칭 중 둘이 대소문자를 무시하면 같습니다. 별칭이 자기 태그와 같은 경우도 포함합니다. 태그 이름을 먼저, 별칭을 나중에 각각 태그순으로 봅니다. 문제는 나중 이름을 가진 항목에 표시하고(그 이름이 별칭이면 `field`는 `aliases`), `target`은 먼저 이름을 가진 태그입니다. | `tag`, `field`, `target` |
| `related-in-hierarchy` | 경고 | `related` 태그가 조상이나 자손이기도 합니다. `related` 항목마다 하나씩 나옵니다. | `tag`, `field`, `target` |
| `unplaced` | 경고 | 항목에 `broader` 키가 없어 계층에 자리가 없습니다. (`"broader": []`이면 루트가 됩니다.) | `tag` |
| `redundant-broader` | 경고 | 상위 태그에 다른 상위 태그를 거쳐서도 도달합니다. | `tag`, `field`, `target` |
| `invalid-frontmatter` | 경고 | `scan`/`usage`: 노트의 프론트매터가 올바른 YAML이 아니거나, 매핑이 아니거나, JSON으로 표현할 수 없습니다. | `path` |
| `overlay-missing-note` | 경고 | 대소문자까지 비교했을 때 `--tags-file` 키와 일치하는 파일이 볼트에 없습니다. | `path` |

## 명령

### check

```sh
tag-ontology check [--names kebab] [--strict] [--json]
```

사전을 검증합니다. 결과에는 공통 필드만 있고 발견한 내용은 모두 `issues`에 들어 있습니다.

### scan

```sh
tag-ontology scan [paths…] [--exclude <glob>…] [--tags-file <file>…] [--json]
```

`paths`(파일이나 폴더, 기본값은 볼트 전체)의 모든 노트를 경로순으로 읽습니다. 사전은 읽지 않습니다.

```json
{
  "schemaVersion": 1,
  "command": "scan",
  "ok": true,
  "issues": [],
  "notes": [
    {
      "path": "03_Resources/ml/Dropout.md",
      "frontmatter": { "type": "resource", "tags": ["dropout", "overfitting"] },
      "tags": ["dropout", "overfitting"],
      "bodyTags": ["deep-learning"],
      "overlayTags": ["rag"],
      "headings": [{ "level": 2, "text": "1.1. Idea" }],
      "links": ["Dropout", "../ml/Overfitting.md"]
    }
  ]
}
```

- `frontmatter`: 파싱한 YAML입니다. 없거나 올바르지 않으면 `null`이며, 올바르지 않을 때는 `invalid-frontmatter` 경고가 나옵니다.
- `tags`: 쓰인 그대로이며, 읽는 쪽이 보고할 수 있도록 중복도 유지합니다.
- `bodyTags`: 태그마다 한 번씩, 처음 나온 순서입니다.
- `overlayTags`: `--tags-file`을 하나 이상 줬을 때만 있습니다. 이 노트에 해당하는 정규화된 태그이며 중복은 없습니다.
- `links`: 본문의 링크 대상을 쓰인 그대로 담습니다(제목과 별칭을 뺀 위키링크 대상, 디코딩한 Markdown 링크의 상대 `.md` 대상). 처음 나온 순서로 한 번씩만 나옵니다. 라이브러리의 `resolveLink`로 해석하세요.

### usage

```sh
tag-ontology usage [paths…] [--exclude <glob>…] [--tags-file <file>…] [--names kebab] [--strict] [--json]
```

노트의 태그(`tags`, `bodyTags`, 제공했다면 `overlayTags`)를 사전과 비교합니다. 사전에 오류가 있으면 이를 보고하고 아래 필드 없이 1로 종료합니다.

```json
{
  "schemaVersion": 1,
  "command": "usage",
  "ok": true,
  "issues": [],
  "scanned": 464,
  "unregistered": [{ "tag": "llm-agent", "notes": ["00_Inbox/Agents.md"], "similar": ["llm-agents"] }],
  "nonCanonical": [{ "path": "02_Areas/ML.md", "tag": "ML", "canonical": "machine-learning" }],
  "unused": ["aes"],
  "redundant": [{ "path": "03_Resources/ml/Dropout.md", "tag": "machine-learning", "narrower": ["dropout"] }]
}
```

- `issues`: 사전의 경고, `paths`에 있는 노트의 `invalid-frontmatter`, `--tags-file` 키가 없는 파일을 가리킬 때의 `overlay-missing-note` 경고입니다.
- `scanned`: `paths`에 있는 노트 수입니다.
- `unregistered`: 사전의 태그나 별칭과 일치하지 않는 노트 태그입니다. 태그순으로 정렬하며 사용한 노트를 함께 보여 줍니다. `similar`에는 오타로 보이는 사전 태그와 다른 미등록 태그를 정렬해 담습니다. 소문자로 바꾸고 글자 수(UTF-16 단위가 아닌 코드 포인트)로 세어, `-`를 뺐을 때 같거나 2 × 최장 공통 부분 수열 길이 ≥ 0.85 × 두 이름의 전체 길이이면 비슷하다고 봅니다. Python의 `difflib`이 근사하는 비율이므로 `vault_meta.py sync`가 찾는 쌍을 모두 찾습니다.
- `nonCanonical`: 사전 태그와 다르게 쓴 노트 태그입니다. 별칭(대소문자 무시)이거나 대소문자가 다른 태그 이름이며, 노트와 표기마다 한 번씩 경로와 태그순으로 나옵니다. `canonical`은 대신 써야 할 이름입니다.
- `unused`: 일치하는 노트도 하위 태그도 없는 사전 태그입니다. 하위 태그가 있는 태그는 묶음용이므로 노트가 없어도 괜찮습니다. **`paths`를 지정해도 볼트 전체를 기준으로 판단**하므로, 범위를 좁혀 실행해도 범위 밖의 태그를 모두 미사용이라고 하지 않습니다.
- `redundant`: 태그와 그 자손(`narrower`)이 함께 붙은 노트입니다. 그런 태그마다 한 행씩, 경로와 태그순으로 나옵니다. 구조를 검토할 후보일 뿐이며, 노트 본문이 두 개념을 직접 설명하는지는 판단하지 않습니다. 예외가 두 가지 있습니다. `facet`이 있는 태그(언어 같은 맥락은 하위 태그와 함께 쓰임)와 노트 자체를 가리키는 태그입니다. 후자는 태그의 이름이나 별칭이 노트의 파일 이름, 이를 ` - `, `(`, `)`, `:`로 나눈 부분, 또는 그 안의 공백으로 구분한 단어와 같은 경우이며, 글자와 숫자만 대소문자 없이 비교합니다.

`--strict`를 쓰면 `unregistered`, `nonCanonical`, `unused`에 항목이 하나라도 있을 때 실패합니다(`redundant` 후보는 해당하지 않음).

라이브러리의 `usage(dictionary, notes, inScope)`는 `scanned`, `unregistered`, `nonCanonical`, `unused`, `redundant`를 돌려주고 CLI가 공통 필드를 더합니다.

### show

```sh
tag-ontology show <tag> [--notes] [--exact] [--exclude <glob>…] [--tags-file <file>…] [--names kebab] [--json]
```

`<tag>`를 이름, 대소문자를 무시한 이름, 대소문자를 무시한 별칭 순서로 찾습니다. 모르는 태그이거나 여러 태그가 가진 별칭이면 2로 종료합니다. 사전에 오류가 있으면 이를 보고하고 1로 종료합니다.

```json
{
  "schemaVersion": 1,
  "command": "show",
  "ok": true,
  "issues": [],
  "tag": "dropout",
  "matchedAlias": "Dropout regularization",
  "entry": { "aliases": ["Dropout regularization"], "description": "Randomly disabling units during training.", "broader": ["deep-learning"], "related": ["overfitting"], "facet": "technique" },
  "placed": true,
  "paths": [["computer-science", "machine-learning", "deep-learning", "dropout"]],
  "descendants": 0,
  "notes": { "direct": 1, "rollup": 1 },
  "notePaths": ["03_Resources/ml/Dropout.md"],
  "draft": { "name": "dropout", "description": "Randomly disabling units during training.", "aliases": ["Dropout regularization"], "parents": ["deep-learning"], "children": [], "related": ["overfitting"] }
}
```

- `issues`: 이 태그가 `tag`나 `target`인 사전 경고와, `--tags-file` 키가 없는 파일을 가리킬 때의 `overlay-missing-note` 경고입니다.
- `matchedAlias`: `<tag>`가 별칭과 일치했을 때만 있습니다.
- `entry`: 파일에 저장된 항목 그대로이며 CLI가 모르는 필드도 포함합니다.
- `placed`: `broader`를 따라 루트(`"broader": []`)에 도달할 수 있는지입니다.
- `paths`: 상위가 없는 태그부터 이 태그까지 이어지는 모든 `broader` 경로입니다.
- `descendants`: 아래에 있는 태그 수입니다.
- `notes`: 이 태그가 붙은 노트 수(`direct`)와 이 태그나 자손이 붙은 노트 수(`rollup`)입니다.
- `notePaths`: `--notes`일 때만 있습니다. 이 태그나 자손이 붙은 노트이며, `--exact`를 쓰면 이 태그가 붙은 노트만 나옵니다.
- `noteMatches`: `--notes`일 때만 `notePaths` 순서로 있습니다. 노트마다 일치한 사전 태그(대소문자를 무시한 사전 키)와 출처(`tags`, `bodyTags`, `overlay`)를 담습니다. 태그순, 그다음 앞에 적은 출처 순서로 정렬합니다. `--exact`를 쓰면 조회한 태그만 포함합니다.
- `draft`: 편집 폼이 보는 형태의 태그입니다. `children`과 양방향 `related`가 채워져 있습니다. 이를 고쳐 `edit` 변경에 넣으세요.

### suggest

```sh
tag-ontology suggest <term> [--limit N] [--json]
```

`<term>`과 일치하는 사전 태그를 제안합니다. 태그 이름의 앞부분, 태그 이름의 일부, 별칭의 앞부분, 별칭의 일부가 일치하는 순서입니다. 태그는 한 번씩만 나옵니다. 일치하는 것이 없으면 검색어를 한 글자씩 세 글자까지 줄여 가며 처음으로 일치하는 검색어를 씁니다. 그래서 철자가 틀린 태그에도 제안이 나옵니다. `--limit`는 양의 정수여야 하며 기본값은 10입니다. 결과가 없어도 성공이며 빈 `suggestions` 목록을 돌려줍니다. 사전에 오류가 있으면 이를 보고하고 1로 종료합니다.

```json
{
  "schemaVersion": 1,
  "command": "suggest",
  "ok": true,
  "issues": [],
  "query": "ont",
  "matched": "ont",
  "suggestions": [
    { "tag": "ontology" },
    { "tag": "wiki", "alias": "Ontology" }
  ]
}
```

- `query`: 입력한 검색어입니다.
- `matched`: 제안을 찾은 검색어입니다. `query` 자체이거나 이를 줄인 것이며, 일치가 없으면 `null`입니다. 0.3.1에서 추가했습니다.
- `suggestions`: 일치한 태그를 순위대로 담습니다. `alias`는 별칭으로 일치했을 때만 있습니다.

`--json`이 없으면 한 줄에 태그 하나를 출력하고, 별칭으로 일치했으면 괄호 안에 표시합니다. 결과가 없으면 `No matching tags.`를 출력합니다.

### subset

```sh
tag-ontology subset <tag…> [--dictionary <file>] [--names <rule>] [--json]
```

요청한 태그를 이름, 대소문자를 무시한 이름, 대소문자를 무시한 별칭 순서로 찾습니다. 모르는 태그이거나 여러 태그가 가진 별칭이면 2로 종료합니다. 사전에 오류가 있으면 이를 보고하고 1로 종료합니다. 선택한 태그에는 `broader`로 도달하는 모든 조상이 포함되며, 마름모꼴 계층에서 겹치는 조상은 한 번만 나옵니다. 항목은 저장된 모든 필드와 함께 복사합니다. 다만 결과에 없는 태그를 가리키는 `related` 참조는 제거하고, 비게 된 `related` 필드는 생략합니다.

`--json`이 없으면 표준 출력은 사전 파일과 같은 형식으로 직렬화한 결과 사전 그 자체입니다. `--json`이 있으면 공통 형식의 `dictionary`에 결과가 들어 있습니다. 이 명령은 아무것도 쓰지 않습니다.

### search-tags

> **실험 기능입니다.** 이 안내가 사라지기 전까지 `search-tags`와 `search-docs`의 필드와 순위는 새 `schemaVersion` 없이 어떤 릴리스에서든 바뀔 수 있습니다.

```sh
tag-ontology search-tags [words…] [--files <file>] [--limit N] [--offset N] [--depth N] [--json]
```

이름, 별칭, 설명의 단어로 태그를 찾습니다. 이름이나 별칭이 검색어와 같은 태그가 먼저 나오고, 그런 태그가 없으면 `usage`와 같은 기준으로 이름이나 별칭이 비슷한 태그가 먼저 나옵니다. 이름이나 별칭이 검색어를 포함하거나 검색어에 포함되는 태그가 그다음이며, 나머지는 단어가 잘 맞는 순서입니다. 단어를 주지 않으면 노트에 많이 쓰인 순서로 모든 태그를 나열합니다. 노트에서 쓰지만 사전에 없는 태그도 빈 `description`과 함께 포함합니다.

```json
{
  "schemaVersion": 1, "command": "search-tags", "ok": true, "issues": [],
  "total": 1,
  "tags": [{
    "tag": "session-expiry", "documents": 4,
    "aliases": ["session timeout"], "description": "When a sign-in stops being valid.",
    "broader": [{ "tag": "authentication", "documents": 23 }], "narrower": [], "related": []
  }]
}
```

- `total`: `--limit`와 `--offset`을 적용하기 전에 일치한 태그 수입니다.
- `documents`: 이 태그나 하위 태그가 붙은 노트 수입니다.
- `narrower`: 최대 열 개이며 `documents`가 많은 순서입니다.

### search-docs

> [`search-tags`](#search-tags)와 마찬가지로 **실험 기능입니다**.

```sh
tag-ontology search-docs [--tags <condition>] [--about <words>] [--title <words>] [--where <name=value>] [--path <path>] [--body <words>] [--files <file>] [--limit N] [--offset N] [--depth N] [--no-next] [--json]
```

노트를 찾아 본문이 아닌 프론트매터를 돌려줍니다. 내용은 노트를 열어 읽으세요. 조건이 하나 이상 필요하고, 빈 조건은 쓸 수 없으며, 노트는 모든 조건을 만족해야 합니다. 실행할 때마다 파일을 읽으므로 갱신할 색인이 없습니다. `scan`처럼 `.gitignore`는 따르지 않으므로, 노트를 빼려면 `--exclude`나 `--files`를 쓰세요.

| 조건 | 노트가 조건을 만족하는 경우 |
| --- | --- |
| `--tags` | 노트의 태그가 식을 만족합니다. `AND`, `OR`, `NOT`, 괄호를 쓸 수 있고 공백은 `AND`입니다. 태그는 대소문자를 무시하고 이름이나 별칭으로 찾으며 하위 태그도 포함합니다. `=tag`는 그 태그만 뜻합니다. 공백이나 괄호가 있거나 `=`로 시작하는 이름은 따옴표로 감쌉니다: `'"session timeout" OR oauth'` |
| `--about` | 노트의 이름이나 설명에 같은 단어가 있습니다. 이름은 제목, 파일 이름, `aliases` 속성입니다 |
| `--title` | 노트의 이름들에 모든 단어가 있습니다. `title` 속성이 없으면 하나뿐인 1단계 제목이, 그것도 없으면 파일 이름이 제목입니다 |
| `--where` | 속성이 그 값이거나 그 아래 값입니다(대소문자 무시). `category=dev`는 `dev`와 `dev/git`을 찾습니다. 목록이면 항목 하나만 맞아도 됩니다. `name!=value`는 반대이고, 그 속성이 없는 노트도 포함합니다. 여러 번 쓸 수 있습니다 |
| `--path` | 그 노트이거나, 그 폴더에 있거나, `--exclude`와 같은 방식의 glob과 일치합니다 |
| `--body` | 노트의 이름이나 본문에 단어나 `"따옴표로 감싼 구절"`이 하나 이상 있습니다. 구절은 대소문자만 무시하고 적은 그대로 찾으며, 단어의 일부여도 찾습니다: `'"[[옛 제목"'` |

노트는 `--about`과 `--body`가 잘 맞는 순서로 나옵니다([BM25](https://en.wikipedia.org/wiki/Okapi_BM25)). 맞는 단어가 많을수록, 드문 단어일수록, 노트가 짧을수록 먼저 나옵니다. 둘 다 없으면 경로순입니다. `the`, `how` 같은 영어 단어는 다른 단어가 없을 때만 셉니다. 규칙적인 영어 복수형은 단수형으로 셉니다(`countries`로 `country`를 찾음). 한국어는 두 음절씩 비교하므로 두 음절 이상인 단어는 조사가 붙어도 찾습니다. 한 음절 단어는 검색어가 그 음절뿐이거나, 노트에도 쓰인 한 음절 조사가 붙은 경우에 찾습니다.

```json
{
  "schemaVersion": 1, "command": "search-docs", "ok": true, "issues": [],
  "total": 4,
  "documents": [{
    "path": "notes/session-timeout.md", "title": "Session timeout", "description": "Why sign-in ends after 30 minutes.",
    "tags": ["session-expiry", "redis"], "properties": { "type": "note" }, "length": 1840
  }],
  "next": [{ "conditions": { "tags": "authentication" }, "total": 23, "because": "authentication is broader than session-expiry" }]
}
```

- `total`: `--limit`와 `--offset`을 적용하기 전에 일치한 노트 수입니다. 일치가 없어도 성공이며 `total`은 0입니다.
- `tags`: 프론트매터, 본문, `--tags-file`의 태그입니다.
- `title`, `description`: 대소문자와 관계없이 그 이름의 속성에서 읽으며, 숫자는 텍스트로 다룹니다.
- `properties`: 나머지 프론트매터입니다. 텍스트가 아닌 `title`이나 `description`도 여기에 들어갑니다.
- `excerpt`: 본문의 앞부분이며 `description`이 없을 때만 대신 나옵니다.
- `match`: `--body`일 때만 있습니다. 가장 잘 맞은 줄을 160자로 자른 것입니다. 노트의 이름만 맞았으면 비어 있습니다.
- `length`: 본문의 글자 수입니다.
- `next`: 해 볼 만한 검색을 규칙으로 계산해 최대 다섯 개 제시합니다. 모두 결과가 있고, 결과가 이번 검색과 똑같은 것은 없습니다. `--body`나 `--about`의 단어가 태그 이름이면, 그 태그의 노트와 태그의 다른 이름으로 하는 검색이 먼저 나옵니다.

모르는 태그나 읽을 수 없는 식이면 2로 종료합니다. 프론트매터를 읽을 수 없는 노트도 본문으로는 검색하며 `issues`에 보고합니다.

### plan

```sh
tag-ontology plan <changes.json> [--names kebab] [--strict] [--json]
```

[변경](#변경-파일)을 메모리의 사전에 순서대로 적용하고 결과를 검증합니다. 아무것도 쓰지 않습니다. 사전이 먼저 `check`를 통과할 필요는 없으므로 변경으로 사전을 고칠 수 있습니다.

```json
{
  "schemaVersion": 1,
  "command": "plan",
  "ok": true,
  "issues": [],
  "base": "sha256:9f2c…",
  "diff": [
    { "tag": "aes", "status": "removed", "before": { "description": "A block cipher.", "broader": ["cryptography"] } },
    { "tag": "dropout", "status": "changed", "before": { "description": "Old.", "broader": ["deep-learning"] }, "after": { "description": "New.", "broader": ["deep-learning"] } },
    { "tag": "llm-agent", "status": "added", "after": { "description": "An LLM that calls tools.", "broader": ["ai"] } }
  ]
}
```

- `issues`: 결과 사전의 문제입니다. 적용할 수 없는 변경이 있으면 `plan`은 거기서 멈춥니다. 이때 `issues`에는 `invalid-change` 하나만 있고 `diff`는 없습니다.
- `base`: 읽은 사전 파일의 해시입니다. `apply`에 전달하세요.
- `diff`: 달라진 항목마다 하나씩 태그순으로 나옵니다. `status`는 `added`, `removed`, `changed` 중 하나입니다. 이름을 바꾸면 `removed` 하나와 `added` 하나로 나오고, 그 태그를 가리키던 태그는 `changed`로 나옵니다.

### apply

```sh
tag-ontology apply <changes.json> --base <hash> [--names kebab] [--strict] [--json]
```

`plan`과 같은 일을 한 뒤, 다음을 모두 만족하면 결과를 씁니다.

1. 사전 파일의 해시가 여전히 `--base`와 같습니다(아니면 종료 코드 3).
2. 결과에 오류가 없고, `--strict`일 때는 경고도 없습니다(아니면 종료 코드 1).
3. `diff`가 비어 있지 않습니다(비었으면 쓸 것이 없으므로 종료 코드 0).

파일은 플러그인이 쓰는 사전 형식으로 저장합니다. 한 줄에 항목 하나, 태그순 정렬이며 CLI가 모르는 필드도 유지합니다. 형식이 다른 파일은 처음 한 번 전체를 다시 씁니다. 새 내용은 같은 폴더의 임시 파일에 쓴 뒤 이름을 바꿔 사전을 대체하므로, 읽는 쪽이 반쯤 쓰인 파일을 볼 일은 없습니다. 잠금은 아니므로 해시 확인과 이름 변경 사이에 일어난 쓰기는 감지하지 못합니다.

```json
{
  "schemaVersion": 1,
  "command": "apply",
  "ok": true,
  "issues": [],
  "base": "sha256:9f2c…",
  "diff": [
    { "tag": "aes", "status": "removed", "before": { "description": "A block cipher.", "broader": ["cryptography"] } },
    { "tag": "dropout", "status": "changed", "before": { "description": "Old.", "broader": ["deep-learning"] }, "after": { "description": "New.", "broader": ["deep-learning"] } },
    { "tag": "llm-agent", "status": "added", "after": { "description": "An LLM that calls tools.", "broader": ["ai"] } }
  ],
  "written": true,
  "hash": "sha256:41ab…"
}
```

- `written`: 파일을 썼는지입니다.
- `hash`: 새 파일의 해시이며 `written`일 때만 있습니다.
- `conflict`: 종료 코드가 3일 때만 있습니다. `{ "base": "<전달한 --base>", "current": "<파일의 해시>" }` 형태입니다. `plan`을 다시 실행하세요.

## 변경 파일

```json
{
  "schemaVersion": 1,
  "changes": [
    { "kind": "add", "draft": { "name": "llm-agent", "description": "An LLM that calls tools.", "aliases": [], "parents": ["ai"], "children": [], "related": [] } },
    { "kind": "edit", "tag": "dropout", "draft": { "name": "dropout", "description": "New.", "aliases": [], "parents": ["deep-learning"], "children": [], "related": ["overfitting"] } },
    { "kind": "delete", "tag": "aes" }
  ]
}
```

형식은 `tag-ontology`가 내보내는 `Change` 타입이며, 플러그인의 편집 폼도 같은 것을 만듭니다. `schemaVersion`은 생략할 수 있고 1이 아닌 값은 거부합니다. 모르는 키도 거부하므로 `parent` 같은 오타는 무시되지 않고 실패합니다(종료 코드 2). `draft`의 필드는 `facet`을 빼고 모두 필요합니다. 선택 필드인 `facet`에 문자열을 넣으면 그 값으로 설정하고, `null`이면 제거하고, 없으면 현재 값을 유지합니다.

각 변경은 바로 앞 변경의 결과에 적용합니다.

- `add`: `description`, `aliases`, `broader`(= `parents`)를 가진 새 항목입니다. `children`의 각 태그에 새 태그가 상위로 추가되고 `related`는 양방향으로 연결됩니다.
- `edit`: 초안 전체가 태그의 설명, 별칭, 상위 태그를 대체합니다. `name`이 다르면 태그와 이를 가리키는 모든 참조의 이름을 바꿉니다. 초안에서 추가하거나 뺀 하위 태그에는 이 태그가 상위로 추가되거나 빠집니다. `related`는 구성이 바뀌었을 때만 다시 씁니다. `children`과 `related`가 빠지지 않도록 `show --json`의 `draft`에서 시작하세요.
- `delete`: 항목을 제거합니다. 하위 태그는 이 태그의 상위 태그 아래로 옮기고, 이 태그를 가리키는 참조는 제거합니다.

변경이 건드리는 모든 항목에서 `description`, `aliases`, `broader`, `related` 이외의 필드는 유지합니다. `facet`은 초안의 선택 필드 `facet`으로 설정하거나 제거할 수 있습니다.
