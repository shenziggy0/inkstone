export const welcome = `# Markdown 写作指南

点进这里的 **粗体**，就会看到两边的星号。再点下一段，星号就会藏起来。

这是一篇可以直接编辑的示例。试着改几个字，看看排版如何更新。

### 代码与推导

\`\`\`typescript
type Note = { title: string; content: string };

function saveNote(note: Note): string {
  return \`# \${note.title}\\n\\n\${note.content}\`;
}
\`\`\`

把公式写进解释里：$E = mc^2$。

### 计划与记录

- [x] 打开一篇 Markdown 文档
- [ ] 记录实现思路
- [ ] 补充验证结果
`;
