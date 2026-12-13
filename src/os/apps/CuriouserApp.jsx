import Icon from '../components/Icons';
import { CURIOUSER_URL } from '../data';

export default function CuriouserApp() {
    return (
        <div className="cos-app cos-curiouser">
            <header className="cos-app-head">
                <p className="cos-kicker">a hobby, written down</p>
                <h1 className="cos-cur-word">Curious<em>er</em></h1>
                <p className="cos-cur-gloss">curious <span aria-hidden="true">+</span> engineer</p>
            </header>

            <div className="cos-lede">
                <p>
                    Most of what we accept every day rests on assumptions nobody really chose. Why is work still nine
                    to five? Can intelligence ever fully understand itself? Questions like these are easy to wonder
                    about and easy to drop.
                </p>
                <p>
                    Curiouser is a hobby: a place to explore ideas like these and write down what turns up. Each
                    question gets argued from both sides, with AI as a sparring partner rather than an authority,
                    checked against the research, and labelled honestly as known, plausible or pure speculation.
                </p>
                <p>
                    The name is meant to be read as <span className="cos-cur-hl">curious-er</span>, a curious engineer:
                    someone who builds software and keeps asking why things work the way they do. It's also a nod to
                    Alice in Wonderland's "curiouser and curiouser", because a good question usually leads to a
                    stranger one.
                </p>
            </div>

            <div className="cos-cur-go">
                <a className="cos-btn cos-cur-btn" href={`${CURIOUSER_URL}/?from=chetas-tab`} target="_blank" rel="noopener noreferrer">
                    Open Curiouser <Icon name="external" size={15} strokeWidth={2.2} />
                </a>
                <span className="cos-cur-note">Opens in a new tab</span>
            </div>
        </div>
    );
}
