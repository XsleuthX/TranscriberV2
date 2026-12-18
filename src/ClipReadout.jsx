import React from 'react';

// Flow subtitle lines for reading without changing the saved text or its cue links.
function dialogue(text) {
  return text.trim().replace(/[ \t]*\r?\n\s*/g, (breaks,i,s) =>
    /[\p{Script=Han}，。！？、；：]/u.test(s[i-1]) && /[\p{Script=Han}，。！？、；：]/u.test(s[i+breaks.length]) ? '' : ' ');
}

export default function ClipReadout({source,speaker,range,text,title,notes,description,extra,tags=[],issue}) {
  const quote=!!text?.trim();
  const details=[...new Set([quote&&title,notes,quote&&description,extra].filter(Boolean))];
  return <div className="clip-readout">
    <div className="clip-byline">
      {source&&<span>{source}</span>}
      {speaker&&<span>{speaker}</span>}
      <time>{range}</time>
    </div>
    {quote?<div className="clip-words" dir="auto">{dialogue(text)}</div>:<>
      <strong>{title}</strong>
      {description&&<div className="clip-description">{description}</div>}
    </>}
    {issue&&<div role="alert" className="log-error">{issue}</div>}
    {(details.length>0||tags.length>0)&&<details>
      <summary>Details</summary>
      {details.map(line=><div key={line}>{line}</div>)}
      {tags.length>0&&<div className="cl-tags">{tags.map((v,j)=><span key={j}>{v}</span>)}</div>}
    </details>}
  </div>;
}
