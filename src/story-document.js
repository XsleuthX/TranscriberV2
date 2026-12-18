// Inline formatting survives clipboard transfer without the application's CSS.
const MARK = "TRANSCRIBER-PROJECT-V1";
const palette = {
  shot: ["#f9e6ae", "#55472c"], super: ["#dce9ff", "#154d91"],
  subtitle: ["#dce9ff", "#154d91"], voice: ["#c8ecd5", "#175438"], gfx: ["#ead9ff", "#603987"],
};
const widths = [42, 347, 211];
const border = "1px solid #8a8e93";
const esc = value => String(value ?? "").replace(/[&<>]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;"}[c]));
const lines = text => String(text).split(/\r\n?|\n/);

function paragraph(text, { size=11, color="#202124", fill="", top=0, bold=false }={}) {
  const style = `font-family:Arial,sans-serif;font-size:${size}pt;color:${color};font-weight:${bold?700:400};` +
    (fill ? `background-color:${fill};` : "");
  // Keep deliberate double spaces (including Chinese punctuation spacing).
  const content = esc(text).replace(/ {2,}/g, s => "&nbsp;".repeat(s.length-1)+" ");
  return `<p style="margin:${top}pt 0 0 0;line-height:1.32;text-align:left"><span style="${style}white-space:pre-wrap">${content || "<br>"}</span></p>`;
}

function cell(html, width, fill="#ffffff", span=1) {
  const style = `width:${width}px;box-sizing:border-box;vertical-align:top;border:${border};padding:6pt 5pt;background-color:${fill};overflow-wrap:anywhere`;
  return `<td width="${width}" valign="top" bgcolor="${fill}"${span>1?' colspan="2"':''} style="${style}">${html || paragraph("")}</td>`;
}

function cardHtml(card, index) {
  const [fill,color] = palette[card.family] || palette.shot;
  const parts = [paragraph(card.label,{fill,color,size:10.5,top:index?10:0})];
  if (card.title) parts.push(paragraph(card.title,{bold:true,top:2}));
  if (card.source) parts.push(paragraph(card.source,{size:9,color:"#626970"}));
  if (card.meta) parts.push(paragraph(card.meta,{size:10,color:"#495970",top:2}));
  if (card.body) for (const line of lines(card.body)) parts.push(paragraph(line));
  if (card.notes) {
    const note = {size:10,fill:"#fffaf0",color:"#80581a"};
    parts.push(paragraph("Producer notes",{...note,bold:true,top:4}));
    for (const line of lines(card.notes)) parts.push(paragraph(line,note));
  }
  return parts.join("");
}

export function storyDocument(rows, title, restoreRows) {
  const headers = ["No.", "Script / 画面", "Instructions"];
  const cols = widths.map(w => `<col width="${w}" style="width:${w}px">`).join("");
  const html = [
    title ? paragraph(title,{size:15,bold:true}) : "",
    `<table width="600" cellspacing="0" cellpadding="0" style="width:600px;table-layout:fixed;border-collapse:collapse;border:${border};font-family:Arial,sans-serif"><colgroup>${cols}</colgroup><tbody>`,
    "<tr>"+headers.map((text,i)=>cell(paragraph(text,{size:10.5}),widths[i],"#fce7ce")).join("")+"</tr>",
  ];
  const plain = title ? [title,""] : [];
  const md = title ? ["# "+title,""] : [];
  let number = 0;
  for (const row of rows) {
    if (row.section != null) {
      html.push("<tr>"+cell(paragraph("§"),widths[0],"#fff471")+
        cell(paragraph(row.section),widths[1]+widths[2],"#fff471",2)+"</tr>");
      plain.push(row.section,"");
      md.push("## "+row.section,"");
      continue;
    }
    number++;
    html.push("<tr>"+cell(paragraph(number),widths[0]));
    plain.push(String(number));
    md.push("### "+number);
    for (const [i,cards] of [row.script,row.instructions].entries()) {
      html.push(cell(cards.map(cardHtml).join(""),widths[i+1]));
      if (!cards.length) continue;
      plain.push(headers[i+1]);
      md.push("**"+headers[i+1]+"**");
      for (const card of cards) {
        plain.push(...[card.label,card.title,card.source,card.meta,card.body].filter(Boolean));
        md.push("- **"+card.label+"**"+(card.meta?" — "+card.meta:""));
        if (card.title) md.push("  "+card.title);
        if (card.source) md.push("  "+card.source);
        if (card.body) md.push(...lines(card.body).map(line=>"  > "+line));
        if (card.notes) {
          plain.push("Producer notes",card.notes);
          md.push("  **Producer notes**",...lines(card.notes).map(line=>"  "+line));
        }
        plain.push("");
        md.push("");
      }
    }
    html.push("</tr>");
  }
  html.push("</tbody></table>");
  if (restoreRows) {
    const payload = MARK+":"+JSON.stringify({mark:MARK, rows:restoreRows});
    const notice = "Transcriber backup • Keep this data to restore the original story.";
    html.push(`<p style="font:7pt monospace;color:#777;overflow-wrap:anywhere">${notice}</p><p style="font:7pt monospace;color:#777;overflow-wrap:anywhere">${esc(payload)}</p>`);
    plain.push(notice,payload);
    md.push(notice,payload);
  }
  const fragment = html.join("");
  return { fragment, html:'<!doctype html><html><head><meta charset="utf-8"></head><body>'+fragment+'</body></html>',
    plain:plain.join("\n"), markdown:md.join("\n") };
}

export function storyFromDocument(text) {
  const index = text.indexOf(MARK+':{');
  if (index < 0) return null;
  const raw = text.slice(index+MARK.length+1).trim();
  // Parse plain text first so literal HTML entities in a script stay verbatim.
  // Only the HTML export needs tag removal and one level of entity decoding.
  try {
    const data = JSON.parse(raw);
    return data?.mark===MARK && Array.isArray(data.rows) ? data.rows : null;
  } catch {
    const fragment = raw.split(/<\/(?:p|div|span|body)>/i,1)[0];
    const json = fragment.replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&");
    try {
      const data = JSON.parse(json);
      if (data?.mark===MARK && Array.isArray(data.rows)) return data.rows;
    } catch { /* Missing or incomplete snapshot. */ }
  }
  return null;
}

export async function copyStoryDocument(doc, preview) {
  try {
    await navigator.clipboard.write([new ClipboardItem({
      "text/html": new Blob([doc.fragment], {type:"text/html"}),
      "text/plain": new Blob([doc.plain], {type:"text/plain"}),
    })]);
    return true;
  } catch {
    // Rich copy can be denied by browser permissions. Leave a visible selection
    // for Ctrl+C if the browser also declines the older copy event.
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(preview);
    selection.removeAllRanges();
    selection.addRange(range);
    let handled = false;
    const copy = event => {
      if (!event.clipboardData) return;
      event.clipboardData.setData("text/html",doc.fragment);
      event.clipboardData.setData("text/plain",doc.plain);
      event.preventDefault();
      handled = true;
    };
    document.addEventListener("copy",copy,true);
    try {
      if (document.execCommand("copy") && handled) {
        selection.removeAllRanges();
        return true;
      }
    } catch { /* Manual copy remains available. */ }
    finally { document.removeEventListener("copy",copy,true); }
    return false;
  }
}
