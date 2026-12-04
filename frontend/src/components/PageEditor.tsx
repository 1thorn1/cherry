import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import { IconCode, IconH1, IconH2, IconList, IconListCheck, IconListNumbers, IconMinus, IconQuote } from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'

// 노션처럼 쓰는 즉시 서식이 보이는 편집기 (TipTap). 저장은 마크다운으로 해서, 기존 메모·검색과 같은 형식을 쓴다.
// 마크다운 단축키가 그대로 먹는다: "# " 제목, "- " 목록, "1. " 번호, "[] " 체크박스, "> " 인용, "```" 코드.
// 파일은 따로 올리는 칸 없이, 본문에 끌어다 놓거나 붙여넣으면 upload로 올리고 돌아온 첨부를 놓은 자리에 넣는다
// (이미지는 그림으로, 다른 파일은 파일 이름 칩으로). 올리기는 부모가, 본문에 넣기는 편집기가 맡는다.
export interface UploadedFile { url: string; name: string; image: boolean }

// 이미지: 모서리·가장자리를 끌어 크기를 바꿀 수 있다(비율 유지). 마크다운 이미지 문법엔 크기 칸이 없어서
// 표준 "제목" 칸에 너비를 적는다 — ![사진](주소 "w=320"). 다른 화면(검색·기록)에서도 깨지지 않는 표준 문법이다.
// 업로드 중인 미리보기(blob: 주소)는 새로고침하면 깨지니 저장하지 않는다.
const WIDTH_TITLE = /^w=(\d+)$/
const SizedImage = Image.extend({
  renderMarkdown: (node) => {
    const src = String(node.attrs?.src ?? '')
    const alt = String(node.attrs?.alt ?? '')
    const width = Number(node.attrs?.width) || 0
    if (!src || src.startsWith('blob:')) return ''
    return width ? `![${alt}](${src} "w=${Math.round(width)}")` : `![${alt}](${src})`
  },
  parseMarkdown: (token, helpers) => {
    const size = WIDTH_TITLE.exec(String(token.title ?? ''))
    return helpers.createNode('image', { src: token.href, alt: token.text, title: size ? null : token.title, width: size ? Number(size[1]) : null })
  },
}).configure({
  allowBase64: false,
  resize: { enabled: true, directions: ['left', 'right', 'bottom-left', 'bottom-right'], minWidth: 80, minHeight: 40, alwaysPreserveAspectRatio: true },
})
export default function PageEditor({ initial, onChange, upload }: {
  initial: string
  onChange: (markdown: string) => void
  upload: (files: File[]) => Promise<UploadedFile[]>
}) {
  const [dragging, setDragging] = useState(false) // 파일을 본문 위로 끌고 있는 중
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: true, autolink: true } }), // 파일 칩·링크는 누르면 새 탭으로
      TaskList,
      TaskItem.configure({ nested: true }),
      SizedImage,
      Placeholder.configure({ placeholder: '자유롭게 적어 보세요. "# " 제목, "- " 목록, "[] " 체크박스 · 파일은 여기로 끌어다 놓기' }),
      Markdown,
    ],
    content: initial,
    contentType: 'markdown',
    immediatelyRender: true,
    onUpdate: ({ editor }) => onChange(editor.getMarkdown()),
    editorProps: {
      attributes: { class: 'page-prose', 'aria-label': '구간 문서 본문' },
      // 편집기 안에서 옮긴 게 아니라 바깥에서 파일을 끌어다 놓은 경우만 가로챈다
      // 놓은 자리(마우스 위치)에 넣으려고 커서를 먼저 그 자리로 옮긴다
      handleDrop: (view, event, _slice, moved) => {
        setDragging(false)
        const files = Array.from(event.dataTransfer?.files ?? [])
        if (moved || files.length === 0) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (at && editor) editor.commands.setTextSelection(at.pos)
        void onFiles(files)
        return true
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? [])
        if (files.length === 0) return false
        void onFiles(files)
        return true
      },
    },
  })

  // 함수 선언(hoisting)이라 위 editorProps에서 먼저 써도 된다. 실행될 때(파일을 놓을 때)는 editor가 이미 있다.
  // 이미지는 올라가길 기다리지 않고 바로 보여 준다: 브라우저 안 임시 주소(blob:)로 먼저 넣고,
  // 업로드가 끝나면 서버 이미지를 미리 받아 둔 뒤 주소만 바꿔치기한다(깜빡임 없이). 실패하면 그 그림을 뺀다.
  async function onFiles(files: File[]) {
    if (!editor) return
    for (const file of files) {
      if (file.type.startsWith('image/')) {
        const preview = URL.createObjectURL(file)
        // 넣자마자 그 그림이 "선택"돼서 다음 파일이 덮어쓰지 않게, 아래 빈 줄로 커서를 옮긴다
        editor.chain().focus().setImage({ src: preview, alt: file.name }).createParagraphNear().run()
        void upload([file]).then(([done]) => {
          if (!done) return swapImage(preview, null)
          const loader = new window.Image()
          loader.onload = loader.onerror = () => swapImage(preview, done.url)
          loader.src = done.url
        })
      } else {
        const [done] = await upload([file])
        if (done) editor.chain().focus().insertContent([{ type: 'text', text: done.name, marks: [{ type: 'link', attrs: { href: done.url } }] }, { type: 'text', text: ' ' }]).run()
      }
    }
  }

  // 임시 주소(preview)로 넣어 둔 그림을 서버 주소로 바꾸거나(url), 업로드 실패면 지운다(null)
  function swapImage(preview: string, url: string | null) {
    if (!editor || editor.isDestroyed) return URL.revokeObjectURL(preview)
    const { tr, doc } = editor.state
    const targets: { pos: number; size: number; attrs: Record<string, unknown> }[] = []
    doc.descendants((node, pos) => {
      if (node.type.name === 'image' && node.attrs.src === preview) targets.push({ pos, size: node.nodeSize, attrs: node.attrs })
    })
    for (const t of targets.reverse()) {
      if (url) tr.setNodeMarkup(t.pos, undefined, { ...t.attrs, src: url })
      else tr.delete(t.pos, t.pos + t.size)
    }
    if (targets.length) editor.view.dispatch(tr)
    URL.revokeObjectURL(preview)
  }

  if (!editor) return null
  const tool = (label: string, icon: ReactNode, run: () => void, active = false) => (
    <button type="button" title={label} aria-label={label} aria-pressed={active} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${active ? 'bg-[var(--wood-soft)] text-[var(--wood-deep)]' : 'text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)]'}`}>
      {icon}
    </button>
  )
  const chain = () => editor.chain().focus()
  return (
    <div>
      {/* 서식 막대: 단축키를 몰라도 쓸 수 있게 작게. 스크롤해도 위에 붙어 있다 */}
      <div className="sticky top-0 z-10 -mx-1 mb-3 flex flex-wrap items-center gap-0.5 bg-[var(--surface)] py-1" role="toolbar" aria-label="서식">
        {tool('큰 제목', <IconH1 size={17} stroke={1.8} />, () => chain().toggleHeading({ level: 1 }).run(), editor.isActive('heading', { level: 1 }))}
        {tool('작은 제목', <IconH2 size={17} stroke={1.8} />, () => chain().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 }))}
        {tool('글머리 목록', <IconList size={17} stroke={1.8} />, () => chain().toggleBulletList().run(), editor.isActive('bulletList'))}
        {tool('번호 목록', <IconListNumbers size={17} stroke={1.8} />, () => chain().toggleOrderedList().run(), editor.isActive('orderedList'))}
        {tool('체크박스', <IconListCheck size={17} stroke={1.8} />, () => chain().toggleTaskList().run(), editor.isActive('taskList'))}
        {tool('인용', <IconQuote size={17} stroke={1.8} />, () => chain().toggleBlockquote().run(), editor.isActive('blockquote'))}
        {tool('코드 블록', <IconCode size={17} stroke={1.8} />, () => chain().toggleCodeBlock().run(), editor.isActive('codeBlock'))}
        {tool('구분선', <IconMinus size={17} stroke={1.8} />, () => chain().setHorizontalRule().run())}
      </div>
      {/* 파일을 끌고 들어오면 놓을 수 있다는 걸 점선으로 알려 준다 */}
      <div onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) setDragging(true) }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
        className={`-mx-3 rounded-xl px-3 transition-colors ${dragging ? 'bg-[var(--sprout-soft)] outline-dashed outline-2 outline-[var(--sprout)]' : ''}`}>
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
