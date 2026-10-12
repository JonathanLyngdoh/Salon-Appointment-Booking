import {Scissors} from 'lucide-react';
import './loading-screen.css';

export default function LoadingScreen({label='Preparing your salon experience'}:{label?:string}){
  return <main className="loading-screen" role="status" aria-live="polite" aria-label={label}>
    <div className="loading-card">
      <span className="loading-icon-wrap"><Scissors className="loading-scissors" size={42} strokeWidth={1.6}/></span>
      <span className="loading-orbit" aria-hidden="true"/>
      <p>{label}</p>
      <span className="loading-progress" aria-hidden="true"><i/></span>
    </div>
  </main>;
}
