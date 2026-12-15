export const welcome = `# Markdown 写作指南

点进这里的 **粗体**，就会看到两边的星号。再点下一段，星号就会藏起来。

这是一篇可以直接编辑的示例。另起一行输入 \`/\`，试试插入表格或清单。

## 引用与标记

> 行到水穷处，坐看云起时。

在行首输入 \`>\` 和空格插入引用。用两对等号包住文字，就能==标出重点==。

## 任务清单

- [x] 打开一篇 Markdown 文档
- [ ] 点击方框，勾选这条任务
- [ ] 新建文稿，写下今天的计划

## 代码与公式

\`\`\`typescript
type Note = { title: string; content: string };

function saveNote(note: Note): string {
  return \`# \${note.title}\\n\\n\${note.content}\`;
}
\`\`\`

用一对美元符号在行内写公式，例如 $E = mc^2$。

## 保存与导出

点击保存，把文稿存为 \`.md\` 文件。点击「导出 → 排版与发布」，可以预览公众号文章、技术博客或分页图文卡片。
`;
