(function(){
var b=document.querySelector('.menu-btn'),n=document.querySelector('.main-nav');
function positionMenu(){var h=document.querySelector('.site-header');if(h&&n)n.style.setProperty('--gct-menu-top',Math.max(0,h.getBoundingClientRect().bottom)+'px');}
if(b)b.addEventListener('click',function(){positionMenu();var o=n.classList.toggle('open');b.setAttribute('aria-expanded',o)});
window.addEventListener('resize',function(){if(n&&n.classList.contains('open'))positionMenu();});
document.querySelectorAll('.sub-toggle').forEach(function(t){t.addEventListener('click',function(e){var li=t.parentElement,o=!li.classList.contains('open');
document.querySelectorAll('.has-sub.open').forEach(function(x){if(x!==li)x.classList.remove('open')});li.classList.toggle('open',o);t.setAttribute('aria-expanded',o)})});
document.addEventListener('click',function(e){if(!e.target.closest('.has-sub'))document.querySelectorAll('.has-sub.open').forEach(function(x){if(window.innerWidth>1120)x.classList.remove('open')})});

// lightbox
var links=[].slice.call(document.querySelectorAll('a.lb'));
links.forEach(function(a,i){a.addEventListener('click',function(e){e.preventDefault();open(i)})});
function open(i){var d=document.createElement('div');d.className='lbx';d.innerHTML='<img alt=""><button class="x" aria-label="Close">×</button><button class="pv" aria-label="Previous">‹</button><button class="nx" aria-label="Next">›</button>';
var im=d.querySelector('img');function show(){im.src=links[i].href}show();document.body.appendChild(d);
function close(){d.remove();document.removeEventListener('keydown',k)}
function k(e){if(e.key==='Escape')close();if(e.key==='ArrowRight'){i=(i+1)%links.length;show()}if(e.key==='ArrowLeft'){i=(i-1+links.length)%links.length;show()}}
document.addEventListener('keydown',k);d.addEventListener('click',function(e){if(e.target===d||e.target.classList.contains('x'))close();if(e.target.classList.contains('nx')){i=(i+1)%links.length;show()}if(e.target.classList.contains('pv')){i=(i-1+links.length)%links.length;show()}})}

// Official color swatch picker on model detail pages
document.querySelectorAll("[data-color-picker]").forEach(function(picker){
  var img=picker.querySelector(".detail-photo img");
  var label=picker.querySelector(".color-current");
  var noteEl=picker.querySelector(".color-photo-note");
  var btns=[].slice.call(picker.querySelectorAll(".swatch-btn"));
  var fallback=picker.getAttribute("data-fallback")||"";
  if(!img||!btns.length)return;
  function select(btn, fromKey){
    var name=btn.getAttribute("data-name")||"";
    var src=btn.getAttribute("data-src")||fallback;
    var note=btn.getAttribute("data-note")||"";
    btns.forEach(function(b){
      var on=b===btn;
      b.classList.toggle("is-selected",on);
      b.setAttribute("aria-selected",on?"true":"false");
      b.tabIndex=on?0:-1;
    });
    if(src)img.src=src;
    if(name){
      img.alt=img.alt.replace(/\s+in\s+.+$/,"")+" in "+name;
      if(label)label.textContent="Color: "+name;
    }
    if(noteEl){
      noteEl.textContent=note;
      noteEl.classList.toggle("is-hidden",!note);
    }
    if(fromKey)btn.focus();
  }
  btns.forEach(function(btn){
    btn.addEventListener("click",function(){select(btn,false)});
  });
  picker.querySelector(".swatch-list").addEventListener("keydown",function(e){
    var i=btns.indexOf(document.activeElement);
    if(i<0)i=btns.findIndex(function(b){return b.classList.contains("is-selected")});
    if(i<0)i=0;
    var n=-1;
    if(e.key==="ArrowRight"||e.key==="ArrowDown")n=(i+1)%btns.length;
    else if(e.key==="ArrowLeft"||e.key==="ArrowUp")n=(i-1+btns.length)%btns.length;
    else if(e.key==="Home")n=0;
    else if(e.key==="End")n=btns.length-1;
    if(n<0)return;
    e.preventDefault();
    select(btns[n],true);
  });
});

function qs(name){
  try{return new URLSearchParams(location.search).get(name)}catch(e){return null}
}
// Forminit public form endpoint. The form ID is public; no API key is used.
var FORMINIT_URL="https://forminit.com/f/ibgian0ivi9";
function mailtoBody(form){
  var skip={_subject:1,_template:1,_captcha:1,_next:1,_honey:1,_replyto:1,_gotcha:1,gct_q7x_check:1};
  var lines=[];
  Array.prototype.forEach.call(form.elements,function(el){
    if(!el.name||skip[el.name]||el.type==="file"||el.type==="submit"||el.type==="button")return;
    if((el.type==="radio"||el.type==="checkbox")&&!el.checked)return;
    var val=(el.value||"").trim();
    if(!val)return;
    lines.push((el.name.replace(/_/g," "))+": "+val);
  });
  return lines.join("\n");
}
function showThanks(form){
  var box=form.parentElement.querySelector(".form-done");
  var fallback=form.parentElement.querySelector(".form-fallback");
  form.hidden=true;
  if(fallback)fallback.hidden=true;
  if(box){
    box.hidden=false;
    var slot=box.querySelector(".form-done-btns");
    if(slot && !slot.childElementCount){
      slot.innerHTML='<a class="btn btn-lime" href="tel:281-559-3171">Call 281-559-3171</a> <a class="btn" href="sms:832-814-0452">Text 832-814-0452</a> <a class="btn" href="'+form.getAttribute("data-thanks")+'">Done</a>';
    }
    box.scrollIntoView({behavior:"smooth",block:"start"});
  }
}

var photoFields=[["attachment","photo1"],["attachment2","photo2"],["attachment3","photo3"]];
var photoTypes={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",tif:"image/tiff",tiff:"image/tiff",heic:"image/heic",svg:"image/svg+xml"};
function photoTotal(photos){return photos.reduce(function(n,p){return n+p.file.size},0)}
function compressPhoto(file,maxSide,quality){
  return new Promise(function(resolve){
    if(!window.URL||!URL.createObjectURL||!window.File||file.type==="image/gif"){resolve(file);return}
    var url=URL.createObjectURL(file),img=new Image(),done=false;
    var timer=setTimeout(function(){finish(file)},10000);
    function finish(result){
      if(done)return;
      done=true;clearTimeout(timer);URL.revokeObjectURL(url);resolve(result);
    }
    img.onerror=function(){finish(file)};
    img.onload=function(){
      try{
        var scale=Math.min(1,maxSide/Math.max(img.naturalWidth,img.naturalHeight));
        var c=document.createElement("canvas");
        c.width=Math.max(1,Math.round(img.naturalWidth*scale));
        c.height=Math.max(1,Math.round(img.naturalHeight*scale));
        var ctx=c.getContext("2d");
        ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
        ctx.drawImage(img,0,0,c.width,c.height);
        c.toBlob(function(blob){
          if(blob && blob.size<file.size){
            finish(new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg",lastModified:file.lastModified}));
          }else finish(file);
        },"image/jpeg",quality);
      }catch(e){finish(file)}
    };
    img.src=url;
  });
}
function convertUnsupported(file){
  // Let browsers that can decode another image format send it as a JPEG.
  return new Promise(function(resolve){
    if(!/^image\//.test(file.type)&&!/\.hei[cf]$/i.test(file.name)){resolve(null);return}
    if(!window.URL||!URL.createObjectURL||!window.File){resolve(null);return}
    var url=URL.createObjectURL(file),img=new Image(),done=false;
    var timer=setTimeout(function(){finish(null)},10000);
    function finish(result){if(done)return;done=true;clearTimeout(timer);URL.revokeObjectURL(url);resolve(result)}
    img.onerror=function(){finish(null)};
    img.onload=function(){
      try{
        var scale=Math.min(1,2000/Math.max(img.naturalWidth,img.naturalHeight));
        var c=document.createElement("canvas");
        c.width=Math.max(1,Math.round(img.naturalWidth*scale));
        c.height=Math.max(1,Math.round(img.naturalHeight*scale));
        var ctx=c.getContext("2d");
        ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
        ctx.drawImage(img,0,0,c.width,c.height);
        c.toBlob(function(blob){
          finish(blob?new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg",lastModified:file.lastModified}):null);
        },"image/jpeg",.88);
      }catch(e){finish(null)}
    };
    img.src=url;
  });
}
async function preparePhotos(original){
  var photos=[];
  for(var i=0;i<photoFields.length;i++){
    var file=original.get(photoFields[i][0]);
    if(!file||typeof file==="string"||(!file.name&&!file.size))continue;
    var ext=(file.name.split(".").pop()||"").toLowerCase();
    var type=(file.type||"").toLowerCase();
    if(type==="image/jpg"||type==="image/pjpeg")type="image/jpeg";
    var supported=Object.keys(photoTypes).some(function(k){return photoTypes[k]===type});
    if(!supported&&(!type||type==="application/octet-stream")&&Object.prototype.hasOwnProperty.call(photoTypes,ext)){
      type=photoTypes[ext];supported=true;
    }
    if(!file.size)throw new Error("One of your photos is empty. Please choose another photo or remove it.");
    if(!supported){
      file=await convertUnsupported(file);
      if(!file)throw new Error("One of your photos is in a format we can't upload. Please use JPG, PNG, WebP or HEIC photos.");
    }else if(type!==file.type&&window.File){
      file=new File([file],file.name,{type:type,lastModified:file.lastModified});
    }
    photos.push({key:photoFields[i][1],file:file});
  }
  var limit=10*1024*1024;
  var passes=[[2000,.85],[1600,.75],[1200,.65]];
  for(var p=0;p<passes.length && (photoTotal(photos)>limit || (p===0&&photos.some(function(x){return x.file.size>3*1024*1024})));p++){
    var order=photos.slice().sort(function(a,b){return b.file.size-a.file.size});
    for(var j=0;j<order.length;j++){
      if(photoTotal(photos)>limit || order[j].file.size>3*1024*1024){
        order[j].file=await compressPhoto(order[j].file,passes[p][0],passes[p][1]);
      }
    }
  }
  if(photoTotal(photos)>limit)throw new Error("Your photos are too large. Please send photos totaling 10 MB or less, or remove a photo and email it to us.");
  return photos;
}

document.querySelectorAll("form.js-gct-form").forEach(function(form){
  var cart=qs("cart")||qs("interest");
  var cartField=form.querySelector("#interested-cart")||form.querySelector('[name="interested_cart"]');
  if(cart && cartField) cartField.value=cart;
  if(form.id==="quoteForm" && qs("preapproval")==="1"){
    var yes=form.querySelector('[name="financing"][value="Yes"]');
    if(yes)yes.checked=true;
    var subject=form.querySelector('[name="_subject"]');
    if(subject)subject.value="Website pre-approval request — Golf Carts of Texas";
    var msg=form.querySelector('[name="message"]');
    if(msg && !msg.value)msg.value="I'd like to get pre-approved for financing (no hard credit pull).";
    var note=document.createElement("p");
    note.className="full lead-p";
    note.textContent="Get Pre-Approved — No Hard Credit Pull. Send this form and our team will follow up with you.";
    form.insertBefore(note,form.firstChild);
    var submit=form.querySelector('[type="submit"]');
    if(submit)submit.textContent="Request Pre-Approval";
  }

  var mailBtn=form.parentElement.querySelector(".form-mailto");
  if(mailBtn){
    mailBtn.addEventListener("click",function(){
      var to=form.getAttribute("data-to")||"Golfcartsoftexas@gmail.com";
      var kind=form.getAttribute("data-kind")||"quote";
      var subject=kind==="trade-in"?"Website trade-in request":(form.id==="quoteForm"&&qs("preapproval")==="1"?"Website pre-approval request":"Website quote request");
      location.href="mailto:"+to+"?subject="+encodeURIComponent(subject)+"&body="+encodeURIComponent(mailtoBody(form));
    });
  }

  var honey=form.querySelector('[name="gct_q7x_check"],[name="_honey"]');
  var honeyTyped=false;
  if(honey){
    // Autofill and password managers can populate hidden fields. Only direct typing counts.
    honey.addEventListener("keydown",function(ev){
      if(ev.isTrusted && document.activeElement===honey && ev.key && ev.key.length===1 && !ev.ctrlKey && !ev.metaKey)honeyTyped=true;
    });
  }

  var sending=false,sent=false;
  var errorBox=null;
  function showError(message){
    if(!errorBox){
      errorBox=document.createElement("div");
      errorBox.className="full form-error";
      errorBox.setAttribute("role","alert");
      errorBox.tabIndex=-1;
      form.appendChild(errorBox);
    }
    errorBox.textContent="";
    var p=document.createElement("p");p.textContent=message;errorBox.appendChild(p);
    var help=document.createElement("p");
    help.appendChild(document.createTextNode("Your information is still here. You can try again, or "));
    function link(href,label){
      var a=document.createElement("a");a.href=href;a.textContent=label;help.appendChild(a);
    }
    link("tel:281-559-3171","call 281-559-3171");
    help.appendChild(document.createTextNode(", "));
    link("sms:832-814-0452","text 832-814-0452");
    help.appendChild(document.createTextNode(", or email "));
    var to=form.getAttribute("data-to")||"Golfcartsoftexas@gmail.com";
    var subjectEl=form.querySelector('[name="_subject"]');
    var kind=form.getAttribute("data-kind")||"quote";
    var subj=(subjectEl&&subjectEl.value)||("Website "+kind+" request");
    link("mailto:"+to+"?subject="+encodeURIComponent(subj)+"&body="+encodeURIComponent(mailtoBody(form)),to);
    help.appendChild(document.createTextNode("."));
    errorBox.appendChild(help);
    form.hidden=false;
    errorBox.hidden=false;
    var fallback=form.parentElement.querySelector(".form-fallback");
    if(fallback)fallback.hidden=false;
    errorBox.focus({preventScroll:true});
    errorBox.scrollIntoView({behavior:"smooth",block:"nearest"});
  }

  function serverError(j,status){
    var code=j&&j.error;
    var detail=j&&typeof j.message==="string"?j.message:"";
    var field=j&&j.fieldName||((/['"]([^'"]+)['"]/.exec(detail)||[])[1])||"";
    if(code==="TOO_MANY_REQUESTS"||status===429)return "Please wait a few seconds and try sending your message again.";
    if(status===413)return "Your message or photos are too large. Please shorten your message or remove some photos.";
    if(field==="sender.email"||code==="FI_SCHEMA_FORMAT_EMAIL")return "Your message wasn't sent. Please check your email address.";
    if(field==="sender.phone"||code==="FI_RULES_PHONE_INVALID")return "Your message wasn't sent. Please check your phone number.";
    if(field==="sender.fullName")return "Your message wasn't sent. Please check your name.";
    if(code==="FI_DATA_VALIDATION")return "Your message wasn't sent. Please shorten your message to 5,000 characters or less and check the other fields.";
    return "Sorry, we couldn't confirm that your message was sent.";
  }

  form.addEventListener("submit",function(e){
    e.preventDefault();
    if(sending||sent)return;
    var btn=form.querySelector('[type="submit"]');
    var original;
    try{original=new FormData(form)}catch(err){showError("Sorry, your message wasn't sent.");return}
    if(errorBox)errorBox.hidden=true;
    sending=true;
    var label=btn?btn.textContent:"";
    if(btn){btn.disabled=true;btn.textContent="Sending…"}

    var controller=window.AbortController?new AbortController():null;
    var timer,finished=false,timedOut=false;
    var hasPhotos=photoFields.some(function(pair){var f=original.get(pair[0]);return f&&typeof f!=="string"&&(f.size||f.name)});
    var timeout=new Promise(function(_,reject){
      timer=setTimeout(function(){
        timedOut=true;finished=true;
        if(controller)controller.abort();
        reject(new Error("Sending took too long, and we couldn't confirm that your message was sent."));
      },hasPhotos?45000:20000);
    });

    var request=(async function(){
      if(!window.fetch)throw new Error("Sorry, your browser couldn't send this message.");
      var photos=await preparePhotos(original);
      if(timedOut)throw new Error("Sending took too long.");
      var fd=new FormData();
      function val(k){var v=original.get(k);return typeof v==="string"?v.trim():""}
      var name=val("name").replace(/[\u2018\u2019]/g,"'");
      var nameOk=true;
      try{nameOk=new RegExp("^[\\p{L}\\p{M}\\p{N} ._'-]+$","u").test(name)}
      catch(err){nameOk=false}
      fd.append(nameOk&&name?"fi-sender-fullName":"fi-text-name",name);
      fd.append("fi-sender-email",val("email"));

      // Preserve phone numbers written in any format the existing form accepts.
      var phone=val("phone"),digits=phone.replace(/\D/g,""),intl="";
      if(/^[+\d\s().-]+$/.test(phone)){
        if(/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)&&phone.charAt(0)!=="+")intl="+1"+digits;
        else if(/^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)&&phone.charAt(0)!=="+")intl="+"+digits;
        else if(/^\+[1-9]\d{7,14}$/.test("+"+digits)&&phone.charAt(0)==="+")intl="+"+digits;
      }
      if(intl)fd.append("fi-sender-phone",intl);
      else fd.append("fi-text-phone",phone);

      var subjectText=val("_subject");
      if(form.getAttribute("data-kind")==="trade-in")subjectText=subjectText||"Website trade-in request — Golf Carts of Texas";
      else if(/\/contact-us(?:\/|\/index\.html)?$/.test(location.pathname)&&qs("preapproval")!=="1")subjectText="Website contact message — Golf Carts of Texas";
      fd.append("fi-text-request_type",subjectText||"Website quote request — Golf Carts of Texas");

      var fields=[
        ["interested_cart","fi-text-interested_cart"],
        ["financing","fi-radio-financing"],
        ["preferred_location","fi-select-preferred_location"],
        ["make_model","fi-text-make_model"],
        ["year","fi-text-year"],
        ["powertrain","fi-radio-powertrain"],
        ["condition","fi-select-condition"],
        ["message","fi-text-message"]
      ];
      fields.forEach(function(pair){if(original.has(pair[0]))fd.append(pair[1],val(pair[0]))});
      fd.append("fi-text-source_page",location.origin+location.pathname);
      photos.forEach(function(p){fd.append("fi-file-"+p.key,p.file,p.file.name)});
      if(honey&&honey.value&&honeyTyped)fd.append("_gotcha",honey.value);

      var options={method:"POST",body:fd,headers:{Accept:"application/json"},credentials:"omit",referrerPolicy:"strict-origin-when-cross-origin"};
      if(controller)options.signal=controller.signal;
      var r;
      try{r=await fetch(FORMINIT_URL,options)}
      catch(err){throw new Error("Sorry, we couldn't confirm that your message was sent. Please check your connection.");}
      var j=null;
      try{j=await r.json()}catch(err){}
      if(!r.ok||!j||j.success!==true||!j.submission||typeof j.submission.hashId!=="string"||!j.submission.hashId){
        throw new Error(serverError(j,r.status));
      }
      // Also mirror the lead into Supabase for the dealer portal (never blocks or breaks Forminit).
      try{
        var supaCfg=window.GCT_SUPABASE||{url:"https://shotmceudbjhwsjezzeb.supabase.co",anonKey:"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNob3RtY2V1ZGJqaHdzamV6emViIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg3ODQ1MTcsImV4cCI6MjExNDM2MDUxN30.cEFXSsGnDeEn2uMk8lmsZK44nuiofk6Fa-PflN3uFqU"};
        var kindAttr=form.getAttribute("data-kind")||"quote";
        var leadSource="Website Quote";
        if(kindAttr==="trade-in")leadSource="Website Trade-In";
        else if(form.id==="quoteForm"&&qs("preapproval")==="1")leadSource="Website Pre-Approval";
        else if(/\/contact-us(?:\/|\/index\.html)?$/.test(location.pathname))leadSource="Website Contact";
        var locVal=val("preferred_location");
        var shopVal=/galveston/i.test(locVal)?"Galveston":(/bacliff/i.test(locVal)?"Bacliff":locVal);
        var tradeParts=[val("year"),val("make_model"),val("powertrain"),val("condition")].filter(Boolean);
        var leadPayload={
          name:name,
          phone:intl||phone,
          email:val("email"),
          source:leadSource,
          request_type:subjectText||"Website quote request — Golf Carts of Texas",
          cart_of_interest:val("interested_cart"),
          trade_in_details:tradeParts.join(" · "),
          shop:shopVal,
          status:"New",
          message:val("message"),
          source_page:location.origin+location.pathname,
          financing:val("financing"),
          external_id:j.submission.hashId
        };
        fetch(supaCfg.url+"/rest/v1/leads",{
          method:"POST",
          headers:{
            "Content-Type":"application/json",
            "apikey":supaCfg.anonKey,
            "Authorization":"Bearer "+supaCfg.anonKey,
            "Prefer":"return=minimal"
          },
          body:JSON.stringify(leadPayload),
          credentials:"omit",
          keepalive:true
        }).catch(function(){});
      }catch(leadErr){}
      return j;
    })();

    Promise.race([request,timeout]).then(function(){
      if(timedOut)return;
      sent=true;
      showThanks(form);
    }).catch(function(err){
      showError(err&&err.message&&!(err instanceof TypeError)?err.message:"Sorry, we couldn't confirm that your message was sent.");
    }).then(function(){
      clearTimeout(timer);
      sending=false;
      if(btn){btn.disabled=sent;btn.textContent=label||"Send"}
    });
  });
});


// Facebook embeds are often blank in locked-down or headless browsers.
// Leave a poster + "Watch on Facebook" link behind the iframe; promote it if the iframe never paints.
document.querySelectorAll(".fb-video").forEach(function(card){
  var frame = card.querySelector(".fb-video-frame");
  var iframe = card.querySelector("iframe");
  if(!frame || !iframe) return;
  var done = false;
  function showFallback(){
    if(done) return;
    done = true;
    card.classList.add("is-fallback");
  }
  // If the iframe errors, or stays at 0x0 / never loads, show the poster.
  iframe.addEventListener("error", showFallback);
  setTimeout(function(){
    try{
      // Cross-origin: we cannot read the Facebook document. If the iframe
      // element itself has no layout box, treat it as blocked.
      var r = iframe.getBoundingClientRect();
      if(r.width < 2 || r.height < 2) showFallback();
    }catch(e){ showFallback(); }
  }, 4000);
});

})();

/* Footer copyright year updates itself every January. */
(function(){
  var y = String(new Date().getFullYear());
  var els = document.querySelectorAll('[data-copyright-year]');
  for (var i = 0; i < els.length; i++) if (els[i].textContent !== y) els[i].textContent = y;
})();

/* Homepage brand jump bar: sit right under the sticky header, and mark the brand in view. */
(function(){
  var bar = document.querySelector('.brand-jump');
  var header = document.querySelector('.site-header');
  if (!bar || !header) return;
  var root = document.documentElement;
  function measure(){
    var hh = Math.round(header.getBoundingClientRect().height);
    root.style.setProperty('--gct-header-h', hh + 'px');
    root.style.setProperty('--gct-jump-h', Math.round(bar.getBoundingClientRect().height) + 'px');
  }
  measure();
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  if (window.ResizeObserver) { var ro = new ResizeObserver(measure); ro.observe(header); ro.observe(bar); }
  var links = [].slice.call(bar.querySelectorAll('a[href^="#"]'));
  var blocks = links.map(function(a){ return document.getElementById(a.getAttribute('href').slice(1)); });
  var track = bar.querySelector('.brand-jump-track');
  var current = null;
  function update(){
    var line = header.getBoundingClientRect().height + bar.getBoundingClientRect().height + 24;
    var idx = -1;
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i] && blocks[i].getBoundingClientRect().top <= line) idx = i;
    }
    var active = idx >= 0 ? links[idx] : null;
    if (active === current) return;
    if (current) { current.classList.remove('is-active'); current.removeAttribute('aria-current'); }
    current = active;
    if (current) {
      current.classList.add('is-active');
      current.setAttribute('aria-current', 'true');
      if (track && track.scrollWidth > track.clientWidth) {
        var l = current.offsetLeft, r = l + current.offsetWidth;
        if (l < track.scrollLeft + 16) track.scrollLeft = Math.max(0, l - 16);
        else if (r > track.scrollLeft + track.clientWidth - 16) track.scrollLeft = r - track.clientWidth + 16;
      }
    }
  }
  var ticking = false;
  window.addEventListener('scroll', function(){
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function(){ ticking = false; update(); });
  }, {passive:true});
  update();
})();
