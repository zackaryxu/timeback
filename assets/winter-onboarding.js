'use strict';

const byId = id => document.getElementById(id);
const steps = [...document.querySelectorAll('[data-step]')];
const progress = byId('progress');
const params = new URLSearchParams(location.search);
const demo = params.get('demo') === '1' || (location.protocol === 'file:' && !params.has('test'));
const test = params.get('test') === '1';
const localhost = ['localhost', '127.0.0.1'].includes(location.hostname);
const configuredApi = document.querySelector('meta[name="chapter-api"]').content.trim().replace(/\/$/, '');
const configuredVideo = document.querySelector('meta[name="winter-training-video"]').content.trim();
const configuredCaptions = document.querySelector('meta[name="winter-training-captions"]').content.trim();
const configuredKit = document.querySelector('meta[name="kit-url"]').content.trim();
const joinKey = new URLSearchParams(location.hash.slice(1)).get('join');
const apiBase = localhost ? '/api/chapters' : configuredApi;
const api = apiBase + (test ? '/test' : '') + '/winter';
const invitationStorageKey = 'timeback-winter-invitation';
const leadName = byId('lead-name');
const city = byId('city');
const school = byId('school');
const trainingContinue = byId('training-continue');
const trainingFeedback = byId('training-feedback');
const requiredWatchSeconds = 60;
const country = byId('country');
const chapterName = () => 'TimeBack at ' + school.value.trim();
const email = byId('email');
const code = byId('email-code');
const codeEntry = byId('email-verify');
const emailStatus = byId('email-status');
const emailAction = byId('email-action-label');
const photoFile = byId('photo-file');
const photoPreview = byId('photo-preview');
const photoPlaceholder = byId('photo-placeholder');
const photoAction = byId('photo-action');
const photoFeedback = byId('photo-feedback');
const resendCode = byId('resend-code');
let invitation = '';
let verifiedEmail = '';
let currentStep = 0;
let photoUrl = '';
let photoData = '';
let photoRevision = 0;
let trainingCompleted = false;
let sending = false;
let busyStep = null;
let resendTimer = null;
let resendDeadline = 0;
let journey = null;
let goalStarted = null;
let goalTimer = null;
const goalDuration = 24 * 60 * 60 * 1000;

function displayGoal() {
  clearTimeout(goalTimer);
  const note = byId('finish-goal');
  const hint = byId('goal-hint');
  if (!note || !hint) return;
  const step = steps[currentStep].id;
  note.hidden = true;
  if (step === 'done') return;
  goalStarted ??= journey?.goalStart?.() ?? null;
  if (!goalStarted) return;
  const deadline = goalStarted + goalDuration;
  const left = deadline - Date.now();
  const message = left > 0
    ? 'Aim to finish by ' + new Date(deadline).toLocaleString('en-US', {
        month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short'
      }) + '.'
    : 'Your 24-hour goal has passed. You can still finish your chapter setup.';
  if (step === 'cover') {
    byId('start-label').textContent = 'Continue my training';
    hint.textContent = message;
  } else {
    note.textContent = message;
    note.hidden = false;
  }
  if (left > 0) goalTimer = setTimeout(displayGoal,Math.min(left,goalDuration));
}
window.addEventListener('pageshow',()=>{ if (goalStarted) displayGoal(); });
document.addEventListener('visibilitychange',()=>{ if (!document.hidden && goalStarted) displayGoal(); });
let playedRanges = [];
let playhead = 0;
let savedSecond = -1;
const draftFields = [leadName, city, school, country, byId('activity-response'), byId('profile-description'), email];

function saveProgress() {
  if (!journey) return;
  const step = steps[currentStep].id;
  if (step === 'done') return;
  const values = Object.fromEntries(draftFields.map(field => [field.id, field.value]));
  journey.saveDraft({step, values, photoData, configuredVideo, playedRanges, playhead, trainingCompleted,
    ...(invitation && email.dataset.pendingAddress === email.value.trim().toLowerCase()
      ? {invitation, resendAt:resendDeadline} : {})});
}

function restoreProgress(draft) {
  if (!draft?.values || draft.done) return 0;
  const index = steps.findIndex(el => el.id === draft.step && el.id !== 'done');
  if (index < 0) return 0;
  for (const field of draftFields) {
    const value = draft.values[field.id];
    if (typeof value === 'string' && value.length <= field.maxLength) field.value = value;
  }
  // The mobile encode has the same 104-second timeline. Preserve watch credit
  // from the earlier file only for this specific change in encoding.
  const sameCut = draft.configuredVideo === configuredVideo ||
    (configuredVideo.endsWith('/chapter-training-6cd386a9.mp4') &&
     draft.configuredVideo === configuredVideo.replace('chapter-training-6cd386a9.mp4','chapter-training-a8a430dc.mp4'));
  if (sameCut && Array.isArray(draft.playedRanges)) {
    playedRanges = draft.playedRanges.filter(range => Array.isArray(range) && range.length === 2 &&
      range.every(Number.isFinite) && range[0] >= 0 && range[0] < range[1] && range[1] <= 7200);
    playhead = Number.isFinite(draft.playhead) ? draft.playhead : 0;
    trainingCompleted = draft.trainingCompleted === true && watchedSeconds() >= requiredWatchSeconds;
  }
  if (typeof draft.photoData === 'string' && draft.photoData.length <= 700000 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(draft.photoData)) {
    photoData = draft.photoData;
    photoUrl = 'data:image/jpeg;base64,' + photoData;
    photoPreview.src = photoUrl;
    photoPreview.hidden = false;
    photoPlaceholder.hidden = true;
    photoAction.textContent = 'Change photo';
  }
  const required = {start:[leadName,city,school,country],activity:[byId('activity-response')],profile:[byId('profile-description')]};
  for (let n = 1; n < index; n++) {
    const id = steps[n].id;
    if ((id === 'training' && !trainingCompleted) || required[id]?.some(field=>!field.value.trim())) return n;
  }
  return index;
}

function watchedSeconds() {
  return playedRanges.reduce((sum,[a,b])=>sum+b-a,0);
}

function feedback(element, message) {
  element.textContent = message;
}

function openStep(index, focus = true) {
  const video = byId('training-video').querySelector('video');
  if (video) {
    if (steps[index].id === 'training') video.preload = 'metadata';
    else if (!video.paused) video.pause();
  }
  currentStep = index;
  steps.forEach((step, stepIndex) => { step.hidden = stepIndex !== index; });
  progress.hidden = false;
  progress.max = steps.length - 1;
  progress.value = index;
  displayGoal();
  if (steps[index].id === 'setup') byId('chapter-name').textContent = chapterName();
  if (steps[index].id === 'review') prepareReview();
  if (journey) {
    journey.step(steps[index].id === 'done' ? 'receipt' : steps[index].id);
    saveProgress();
  }
  if (focus) {
    window.scrollTo(0, 0);
    steps[index].querySelector('h1').focus({ preventScroll: true });
  }
}

function locationText() {
  return [city.value.trim(), country.value.trim()].filter(Boolean).join(', ');
}

function prepareReview() {
  byId('review-chapter').textContent = chapterName();
  byId('review-location').textContent = locationText();
  byId('review-description').textContent = byId('profile-description').value.trim();
  byId('review-lead').textContent = leadName.value.trim();
  const image = byId('review-photo');
  image.hidden = !photoData;
  if (image.hidden) image.removeAttribute('src');
  else image.src = photoUrl;
  const initials = byId('review-initials');
  initials.hidden = !image.hidden;
  initials.textContent = leadName.value.trim().split(/\s+/, 2).map(part => [...part][0]).join('').toUpperCase();
}

function releasePhoto() {
  photoRevision++;
  if (photoUrl.startsWith('blob:')) URL.revokeObjectURL(photoUrl);
  photoUrl = '';
  photoData = '';
  photoPreview.removeAttribute('src');
  photoPreview.hidden = true;
  photoPlaceholder.hidden = false;
  photoAction.textContent = 'Upload a profile photo';
}

function requireTrainingPlayback(video) {
  const label = byId('training-label') || trainingContinue.firstChild;
  let lastRemaining;
  // Keep the button focusable so a tap or keyboard attempt can explain the wait.
  trainingContinue.setAttribute('aria-disabled', 'true');
  trainingContinue.classList.add('watch-required');

  function hint(message) {
    if (lastRemaining && !video.error && trainingFeedback.textContent !== message) {
      feedback(trainingFeedback, message);
    }
  }

  // The button and the gate share one clock. Only announce status changes,
  // keeping the per-second text outside the live region.
  function updateCountdown(watched) {
    const remaining = Math.max(0, Math.ceil(requiredWatchSeconds - watched));
    if (remaining === lastRemaining) return;
    const justUnlocked = lastRemaining > 0 && remaining === 0 && steps[currentStep].id === 'training';
    lastRemaining = remaining;
    if (remaining) {
      const time = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
      label.textContent = 'Continue in ' + time;
      trainingContinue.style.setProperty('--watch-progress', watched / requiredWatchSeconds);
      return;
    }
    trainingContinue.removeAttribute('aria-disabled');
    label.textContent = 'Continue';
    feedback(trainingFeedback, 'You can continue now.');
    if (justUnlocked) {
      journey?.mark('unlock');
      if (matchMedia('(prefers-reduced-motion: no-preference)').matches) trainingContinue.classList.add('just-unlocked');
    }
  }

  updateCountdown(watchedSeconds());
  hint(playedRanges.length ? 'Resume the video to continue.' : 'Press play to start the countdown.');
  for (const event of ['animationend', 'animationcancel']) {
    trainingContinue.addEventListener(event, () => trainingContinue.classList.remove('just-unlocked'));
  }

  function checkPlayback() {
    // Union distinct played ranges across visits, ignoring seeks and repeats.
    const ranges = video.played;
    const combined = playedRanges.map(range=>range.slice());
    for (let i = 0; i < ranges.length; i++) combined.push([ranges.start(i),ranges.end(i)]);
    playedRanges = [];
    for (const [start,end] of combined.sort((a,b)=>a[0]-b[0])) {
      const prev = playedRanges.at(-1);
      if (prev && start <= prev[1]) prev[1] = Math.max(end,prev[1]);
      else if (end > start) playedRanges.push([start,end]);
    }
    const watched = watchedSeconds();
    if (video.readyState && !video.seeking) playhead = video.currentTime;
    if (journey && steps[currentStep].id === 'training') {
      journey.watch(watched);
      if (savedSecond !== Math.floor(watched) || video.paused) {
        savedSecond = Math.floor(watched);
        saveProgress();
      }
    }
    updateCountdown(watched);
  }

  video.addEventListener('timeupdate', checkPlayback);
  video.addEventListener('pause', () => {
    checkPlayback();
    hint('Resume the video to continue.');
  });
  video.addEventListener('playing', () => {
    journey?.mark('play');
    hint('Watch 1 minute to unlock Continue.');
  });
  video.addEventListener('waiting', () => hint('Loading video. Countdown paused.'));
  video.addEventListener('ended', () => {
    checkPlayback();
    hint('Watch the parts you skipped to continue.');
  });
  // Read any final fraction of playback before classifying an early tap.
  trainingContinue.form.addEventListener('submit', () => {
    if (!lastRemaining) return;
    checkPlayback();
    if (video.ended) return;
    hint(video.paused ? 'Press play to resume the countdown.' : 'Keep watching to unlock Continue.');
  }, true);
  if (playhead > 0) video.addEventListener('loadedmetadata',()=>{
    if (playhead < video.duration) video.currentTime = playhead;
  },{once:true});
  video.addEventListener('error', () => {
    journey?.mark('playError');
    if (trainingContinue.hasAttribute('aria-disabled')) {
      feedback(trainingFeedback, 'The video couldn’t load. Refresh to try again.');
    }
  }, {once: true});
}

function mountTrainingVideo(container, url, captions) {
  const video = document.createElement('video');
  if (captions && new URL(captions, location.href).origin !== location.origin) video.crossOrigin = 'anonymous';
  video.controls = true;
  video.playsInline = true;
  video.preload = 'none';
  if (/\/chapter-training-[a-f0-9]+\.mp4$/.test(url)) video.poster = url.replace(/\.mp4$/, '.jpg');
  video.src = url;
  video.setAttribute('aria-label', 'TimeBack chapter leader training');
  if (captions) {
    const track = document.createElement('track');
    track.kind = 'captions';
    track.srclang = 'en';
    track.label = 'English';
    track.src = captions;
    track.default = true;
    video.append(track);
  }
  video.addEventListener('error', () => {
    container.hidden = true;
    byId('training').querySelector('.training-guide').hidden = false;
  }, {once: true});
  // Optional timing preview stays inside the demo's no-signup, no-analytics path.
  if (!test && (!demo || params.get('watch') === '1')) requireTrainingPlayback(video);
  container.replaceChildren(video);
}

function trainingUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value, location.href);
    if (url.username || url.password) return null;
    if (url.protocol === 'https:') return url;
    // Let the bundled files play in the local preview without allowing remote HTTP.
    if ((localhost || (demo && location.protocol === 'file:')) &&
        value.startsWith('./') && url.origin === location.origin) return url;
  } catch { /* A missing or invalid URL leaves training unavailable. */ }
  return null;
}

function renderTraining() {
  const container = byId('training-video');
  const url = trainingUrl(configuredVideo);
  if (!url) return false;
  if (/\.(mp4|webm)$/i.test(url.pathname)) {
    mountTrainingVideo(container, url.href, trainingUrl(configuredCaptions)?.href);
    return true;
  }
  if (url.protocol !== 'https:') return false;
  const frame = document.createElement('iframe');
  frame.loading = 'lazy';
  frame.src = url.href;
  frame.title = 'TimeBack chapter leader training';
  frame.allow = 'autoplay; fullscreen; picture-in-picture';
  frame.referrerPolicy = 'no-referrer';
  container.replaceChildren(frame);
  return true;
}

async function request(path, method, payload, bearer) {
  const response = await fetch(api + path, {
    method,
    ...(path === '/receipt' && typeof AbortSignal.timeout === 'function' ? {signal:AbortSignal.timeout(20000)} : {}),
    headers: {
      Authorization: 'Bearer ' + bearer,
      ...(payload ? {'Content-Type': 'application/json'} : {})
    },
    ...(payload ? {body: JSON.stringify(payload)} : {}),
    cache: 'no-store',
    referrerPolicy: 'no-referrer'
  });
  let result;
  try { result = await response.json(); } catch { throw Error('The connection was interrupted. Try again.'); }
  if (!response.ok) {
    const error = new Error(result.error || 'TimeBack could not complete this step. Try again.');
    error.code = result.code;
    throw error;
  }
  return result;
}

function busy(isBusy) {
  sending = isBusy;
  if (isBusy) busyStep = steps[currentStep];
  const step = busyStep || steps[currentStep];
  step.querySelectorAll('button, input').forEach(control => {
    control.disabled = isBusy || (control === resendCode && resendTimer !== null);
  });
  if (!isBusy) busyStep = null;
}

function showCodeEntry(show) {
  codeEntry.hidden = !show;
  code.required = show;
  byId('email-title').textContent = show ? 'Check your email' : 'Enter your email';
  emailAction.textContent = demo || show || verifiedEmail ? 'Continue' : 'Get code';
}

function cooldown(resendAt = 0) {
  resendDeadline = resendAt;
  clearTimeout(resendTimer);
  function update() {
    const left = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
    const remaining = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    resendCode.textContent = left ? 'Resend code in ' + remaining : 'Resend code';
    resendCode.disabled = sending || left > 0;
    resendTimer = left ? setTimeout(update, Math.min(1000, resendAt - Date.now())) : null;
  }
  update();
}

function currentAddress(address) {
  if (email.value.trim().toLowerCase() !== address) throw Error('Your email changed. Get a new code for this address.');
}

function resetVerification(newInvitation) {
  verifiedEmail = '';
  code.value = '';
  showCodeEntry(false);
  cooldown();
  if (newInvitation) {
    invitation = '';
    email.dataset.pendingAddress = '';
    try { sessionStorage.removeItem(invitationStorageKey); } catch { /* Browser storage is optional. */ }
  }
}

function recoverVerification(error) {
  if (error.code === 'invitation_expired' || error.code === 'invalid_winter_invitation') {
    resetVerification(true);
    return 'Your setup session expired. Request a new code below.';
  }
  if (error.code === 'email_verification_required') {
    resetVerification(false);
    return 'Your email verification expired. Request a new code below.';
  }
  return '';
}

async function sendCode(address, resend = false) {
  const sent = await request('/email-code', 'POST', {email: address}, invitation);
  currentAddress(address);
  const delivered = ['sent', 'sending', 'unknown', 'test-only'].includes(sent.status);
  if (!delivered) {
    feedback(emailStatus, 'The verification code could not be sent. Try again shortly.');
    return false;
  }
  const resendAt = Date.now() + (sent.retryAfter || 60) * 1000;
  if (!journey) {
    try {
      sessionStorage.setItem(invitationStorageKey, JSON.stringify({joinKey, invitation, address, resendAt}));
    } catch { /* Browser storage is optional. */ }
  }
  code.value = '';
  showCodeEntry(true);
  feedback(emailStatus, sent.status === 'test-only'
    ? 'Test code: ' + sent.testCode
    : sent.status === 'sent'
      ? (resend ? 'We sent a new code. Use the most recent email.' : 'We sent your code. If you don’t see it, check your spam folder.')
      : 'Your code may still be on its way. Check your inbox and spam folder.');
  cooldown(resendAt);
  journey?.mark('codeField');
  saveProgress();
  return true;
}

async function verifyEmail() {
  const address = email.value.trim().toLowerCase();
  if (email.dataset.pendingAddress !== address) {
    let started;
    try {
      started = await request('/start', 'POST', {email: address, ...(journey ? {journey:journey.id} : {})}, joinKey);
    } catch (error) {
      // An older service can reject the optional field before issuance.
      // Never retry an uncertain request or the code email itself.
      if (!journey || error.code !== 'unsupported_field') throw error;
      started = await request('/start','POST',{email:address},joinKey);
    }
    currentAddress(address);
    invitation = started.invitation;
    if (!invitation) throw Error('Could not start email verification.');
    email.dataset.pendingAddress = address;
    saveProgress();
    await sendCode(address);
    return false;
  }
  if (codeEntry.hidden) {
    await sendCode(address);
    return false;
  }
  if (!code.checkValidity()) {
    code.reportValidity();
    return false;
  }
  await request('/verify-email', 'POST', {email: address, code: code.value.trim()}, invitation);
  currentAddress(address);
  verifiedEmail = address;
  code.value = '';
  showCodeEntry(false);
  feedback(emailStatus, 'Email verified.');
  return true;
}

function safeLink(id, value) {
  const link = byId(id);
  link.hidden = true;
  if (!value) return;
  let url;
  try { url = new URL(value, location.origin); } catch { return; }
  if (url.protocol !== 'https:' && !(localhost && url.origin === location.origin)) return;
  link.href = url.href;
  link.hidden = false;
}

function celebrate() {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const burst = byId('celebration'); burst.replaceChildren();
    for (let n = 0; n < 28; n++) {
      const piece = document.createElement('i');
      piece.style.setProperty('--x', `${(Math.random() - .5) * 650}px`);
      piece.style.setProperty('--turn', `${Math.random() * 600 - 300}deg`);
      piece.style.setProperty('--delay', `${Math.random() * .2}s`);
      burst.append(piece);
    }
    setTimeout(() => burst.replaceChildren(), 2200);
  }
}

function showReceipt(result, celebrateSetup = false) {
  if (!result.claimed || result.chapter?.status !== 'official') throw Error('Chapter setup has not completed.');
  byId('done-sub').textContent = result.chapter.name;
  safeLink('intro-slides', configuredKit || result.kitUrl);
  safeLink('chapter-page', result.publication?.status === 'published' ? result.chapterUrl : null);
  const status = result.ownerLinkEmailStatus;
  const profileStatus = result.recognitionEmailStatus;
  let message;
  if (test || result.publication?.status === 'test-only') {
    message = 'Test setup only. No email was sent.';
  } else if (status === 'sent') {
    message = 'Check your inbox for “Edit your TimeBack chapter profile.” Keep the link private.';
  } else if (status === 'unknown' || status === 'sending') {
    message = 'Your private chapter management email is being checked. Do not repeat setup.';
  } else if (status === 'pending') {
    message = 'Your chapter is recorded. Your private chapter management email is queued.';
  } else if (status === 'failed' || status === 'disabled' || status === 'cancelled' || status === 'held') {
    message = 'Your chapter is recorded. Email delivery needs attention from TimeBack.';
  } else {
    message = 'Your chapter is recorded. Email delivery status is unavailable.';
  }
  if (!test && profileStatus === 'sent') message += ' We also emailed your personal profile link.';
  feedback(byId('email-confirmation'), message);
  if (journey) {
    journey.saveDraft({done:true, invitation});
    byId('save-warning').hidden = true;
    try { sessionStorage.removeItem(invitationStorageKey); } catch { /* Storage is optional. */ }
  }
  openStep(steps.length - 1);
  if (celebrateSetup) celebrate();
}

async function confirmChapter() {
  if (sending) return;
  busy(true);
  feedback(byId('submit-status'), '');
  try {
    if (demo) {
      showReceipt({
        claimed: true,
        chapter: {name: chapterName(), status: 'official'},
        publication: {status: 'test-only'},
        ownerLinkEmailStatus: 'disabled',
        recognitionEmailStatus: 'disabled'
      }, true);
      feedback(byId('email-confirmation'), '');
      byId('demo-note').hidden = false;
      return;
    }
    const payload = {
      name: leadName.value.trim(),
      city: city.value.trim(),
      school: school.value.trim(),
      country: country.value.trim(),
      email: email.value.trim().toLowerCase(),
      chapter: chapterName(),
      activityResponse: byId('activity-response').value.trim(),
      description: byId('profile-description').value.trim(),
      trainingCompleted,
      roleAccepted: byId('role-consent').checked,
      listingConsent: byId('listing-consent').checked,
      emailConsent: byId('email-consent').checked,
      ...(photoData ? {photo: photoData} : {})
    };
    journey?.mark('submit');
    const result = await request('/confirm', 'POST', payload, invitation);
    showReceipt(result, true);
  } catch (error) {
    journey?.mark('submitError');
    const retryMessage = recoverVerification(error);
    if (retryMessage) {
      feedback(emailStatus, retryMessage);
      openStep(steps.indexOf(byId('setup')));
    } else {
      feedback(byId('submit-status'), error.message);
    }
  } finally {
    busy(false);
  }
}

function seedDemo() {
  leadName.value = 'Morgan Lee';
  city.value = 'San Mateo';
  school.value = 'San Mateo High School';
  country.value = 'United States';
  email.value = 'morgan@example.com';
  byId('activity-response').value = 'I’d invite ninth graders to a workshop in our school library before finals. We’d use our actual exam schedule to plan a week of studying around sports, jobs, and time with friends. Everyone would leave with a plan they could try the next day.';
  byId('profile-description').value = 'Our chapter helps students make time for school, activities, and rest. At San Mateo High School, we’ll run practical workshops on planning busy weeks and staying focused.';
}

email.addEventListener('input', () => {
  if (email.value.trim().toLowerCase() === email.dataset.pendingAddress) return;
  resetVerification(true);
  feedback(emailStatus, '');
});
async function runEmailAction(resend = false) {
  if (verifiedEmail && verifiedEmail === email.value.trim().toLowerCase()) return true;
  const checking = !resend && !codeEntry.hidden;
  journey?.mark(resend ? 'resend' : checking ? 'submitCode' : 'request');
  busy(true);
  feedback(emailStatus, '');
  if (resend) resendCode.textContent = 'Resending code…';
  else emailAction.textContent = checking ? 'Checking code…' : 'Sending code…';
  const slow = setTimeout(() => {
    if (!checking && !resend) journey?.mark('slowCode');
    feedback(emailStatus, checking
      ? 'Still checking your code. Please keep this page open.'
      : 'Still sending your code. Please keep this page open.');
  }, 5000);
  try {
    if (resend) {
      await sendCode(email.value.trim().toLowerCase(), true);
      return false;
    }
    return await verifyEmail();
  } catch (error) {
    journey?.mark(error.code === 'invalid_or_expired_verification_code' ? 'badCode' : 'codeError');
    const messages = {
      invalid_or_expired_verification_code: 'That code is incorrect or expired. Try the latest code from your email.',
      verification_resend_wait: 'Please wait a minute between code requests.',
      verification_daily_limit: 'You’ve reached today’s code limit. Try again tomorrow.'
    };
    feedback(emailStatus, recoverVerification(error) || messages[error.code] || error.message);
    return false;
  } finally {
    clearTimeout(slow);
    busy(false);
    saveProgress();
    showCodeEntry(!codeEntry.hidden);
    if (resend && resendTimer === null) resendCode.textContent = 'Resend code';
    if (!codeEntry.hidden && !verifiedEmail) {
      code.focus();
      if (checking) code.select();
    }
  }
}

resendCode.addEventListener('click', () => {
  if (sending || resendTimer !== null || !invitation || email.dataset.pendingAddress !== email.value.trim().toLowerCase()) return;
  runEmailAction(true);
});
document.querySelectorAll('[data-back]').forEach(button => {
  button.addEventListener('click', () => openStep(currentStep - 1));
});
byId('skip-photo').addEventListener('click', () => {
  journey?.mark('skip');
  photoFile.value = '';
  releasePhoto();
  feedback(photoFeedback, '');
  openStep(currentStep + 1);
});
photoFile.addEventListener('change', async () => {
  releasePhoto();
  saveProgress();
  const revision = photoRevision;
  const file = photoFile.files[0];
  feedback(photoFeedback, '');
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .82));
    if (!blob || blob.size > 512 * 1024) throw Error('Choose a smaller photo.');
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    if (revision !== photoRevision) return;
    photoData = data.split(',')[1];
    photoUrl = URL.createObjectURL(blob);
    photoPreview.src = photoUrl;
    photoPreview.hidden = false;
    photoPlaceholder.hidden = true;
    photoAction.textContent = 'Change photo';
    saveProgress();
  } catch (error) {
    if (revision !== photoRevision) return;
    journey?.mark('photoError');
    photoFile.value = '';
    feedback(photoFeedback, error.message === 'Choose a smaller photo.' ? error.message : 'Choose a valid image file.');
  }
});
document.querySelectorAll('form[data-step]').forEach(form => {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    if (form.id === 'start') [leadName, city, school, country].forEach(field => { field.value = field.value.trim(); });
    if (!form.reportValidity()) return;
    if (form.id === 'cover') goalStarted ??= journey?.goalStart?.(true) ?? Date.now();
    if (form.id === 'setup' && !demo && !(await runEmailAction())) return;
    if (form.id === 'personalize' && photoFile.files.length && !photoData) {
      feedback(photoFeedback, 'Your photo is loading.');
      return;
    }
    if (form.id === 'review') {
      await confirmChapter();
      return;
    }
    if (form.id === 'training') {
      if (trainingContinue.hasAttribute('aria-disabled')) {
        journey?.mark('early');
        return;
      }
      trainingCompleted = true;
    }
    const response = form.querySelector('textarea');
    if (response) response.value = response.value.trim();
    if (form.id === 'personalize') journey?.mark(photoData ? 'photo' : 'skip');
    openStep(currentStep + 1);
  });
});

async function initialize() {
  let initialStep = 0;
  if (demo) {
    seedDemo();
    showCodeEntry(false);
  }
  if (!demo) {
    if (!joinKey || !/^[A-Za-z0-9_-]{43}$/.test(joinKey)) {
      byId('entry-status').textContent = 'Open the chapter setup link shared by TimeBack.';
      byId('entry-status').hidden = false;
      return;
    }
    if (!apiBase || (!localhost && test)) {
      byId('entry-status').textContent = 'Chapter setup is not available yet.';
      byId('entry-status').hidden = false;
      return;
    }
    let draft;
    if (!test && !localhost && params.get('qa') !== '1' && location.origin === 'https://jointimeback.org' &&
        apiBase === 'https://msdawliajqdgungoaqvc.supabase.co/functions/v1/timeback-chapters' &&
        window.openWinterProgress) {
      try {
        journey = await window.openWinterProgress(joinKey,api);
        draft = await journey.readDraft();
        initialStep = restoreProgress(draft);
        const note = byId('save-note');
        if (!journey.persistent) note.textContent = 'Keep this tab open to save your progress. We count steps and return visits to improve signup.';
        note.hidden = false;
        for (const field of draftFields) field.addEventListener('input',()=>{
          journey.input();
          saveProgress();
        });
        for (const control of byId('review').querySelectorAll('input[type=checkbox]')) control.checked = false;
      } catch { /* Unsupported storage or crypto never blocks setup. */ }
    }
    if (!renderTraining()) {
      byId('entry-status').textContent = 'The training video is not available yet.';
      byId('entry-status').hidden = false;
      return;
    }
    const status = byId('entry-status');
    let saved;
    if (draft?.invitation) {
      saved = {joinKey, invitation:draft.invitation, address:email.value.trim().toLowerCase(), resendAt:draft.resendAt};
    } else if (!draft) {
      try { saved = JSON.parse(sessionStorage.getItem(invitationStorageKey)); } catch { /* Optional storage. */ }
    }
    if (saved?.joinKey === joinKey && /^[A-Za-z0-9_-]{43}$/.test(saved.invitation)) {
      status.textContent = 'Checking your saved progress…';
      status.hidden = false;
      try {
        const result = await request('/receipt', 'GET', null, saved.invitation);
        invitation = saved.invitation;
        if (result.claimed) {
          status.hidden = true;
          showReceipt(result);
          return;
        }
        if (draft?.done) throw Error('Receipt unavailable');
        email.value = saved.address;
        email.dataset.pendingAddress = saved.address;
        if (result.verified) {
          verifiedEmail = saved.address;
          showCodeEntry(false);
          feedback(emailStatus,'Email verified.');
        } else if (result.codePending || !journey || (result.retryAfter || 0) > 0) {
          showCodeEntry(true);
          cooldown(Math.max(Number.isFinite(saved.resendAt) ? saved.resendAt : 0,
            Date.now() + (result.retryAfter || 0)*1000));
          feedback(emailStatus, 'Enter the most recent code from your email.');
        } else {
          resetVerification(false);
          feedback(emailStatus,'Get a fresh code to continue. Your other answers are saved.');
        }
      } catch (error) {
        const message = recoverVerification(error);
        if (draft?.done || (!message && draft?.invitation)) {
          status.textContent = 'We couldn’t check your saved progress. Refresh this page to try again.';
          return;
        }
        if (message) feedback(emailStatus,message);
      }
      status.hidden = true;
    }
    if (!verifiedEmail) initialStep = Math.min(initialStep,steps.indexOf(byId('setup')));
  } else {
    renderTraining();
  }
  openStep(initialStep, false);
}
initialize();
