export type LanguageConfig = { 
  id: string; 
  name: string; 
  version: string; 
  image: string; 
  filename: string; 
  compile?: string[]; 
  run: string[]; 
  monaco: string; 
  extension: string 
};
// Keep runner images and commands here: adding a language is one config entry plus its Dockerfile.
export const languages: Record<string, LanguageConfig> = {
  python: { 
    id:'python', 
    name:'Python', 
    version:'3.13', 
    image:'devverse/python:3.13',
    filename:'main.py', 
    run:['python3','/workspace/main.py'], 
    monaco:'python', 
    extension:'py'
   },
  javascript: { 
    id:'javascript', 
    name:'JavaScript', 
    version:'Node 22',
    image:'devverse/node:22', 
    filename:'main.js', 
    run:['node','/workspace/main.js'], 
    monaco:'javascript', 
    extension:'js'
   },
  java: { 
    id:'java',
     name:'Java', 
     version:'OpenJDK 17 (local) / 21 (Docker)', 
     image:'devverse/java:21', 
     filename:'Main.java',
      compile:['javac','-d','/tmp/build','/workspace/Main.java'], 
      run:['java','-cp','/tmp/build','Main'], 
      monaco:'java',
      extension:'java'
    },
  c: { 
    id:'c', 
    name:'C', 
    version:'GCC 12 (local) / 14 (Docker)', 
    image:'devverse/c:14', 
    filename:'main.c', 
    compile:['gcc','-O2','-pipe','-o','/tmp/build/program','/workspace/main.c'], 
    run:['/tmp/build/program'], 
    monaco:'c', 
    extension:'c' 
  },
  cpp: { 
    id:'cpp', 
    name:'C++', 
    version:'G++ 12 (local) / 14 (Docker)', 
    image:'devverse/cpp:14', 
    filename:'main.cpp', 
    compile:['g++','-O2','-pipe','-std=c++20','-o','/tmp/build/program','/workspace/main.cpp'], 
    run:['/tmp/build/program'], monaco:'cpp', extension:'cpp'
   },
  go: { 
    id:'go', 
    name:'Go',
    version:'1.19 (local) / 1.23 (Docker)', 
    image:'devverse/go:1.23', 
    filename:'main.go', 
    compile:['go','build','-o','/tmp/build/program','/workspace/main.go'], 
    run:['/tmp/build/program'], 
    monaco:'go', 
    extension:'go' 
  },
  rust: {
     id:'rust', 
     name:'Rust', 
     version:'1.63 (local) / 1.83 (Docker)', 
     image:'devverse/rust:1.83', 
     filename:'main.rs', 
     compile:['rustc','-O','-o','/tmp/build/program','/workspace/main.rs'], 
     run:['/tmp/build/program'], 
     monaco:'rust', 
     extension:'rs' 
    },
  typescript: {
     id:'typescript', 
     name:'TypeScript', 
     version:'TypeScript 5.7 / Node 22',
     image:'devverse/node:22', 
     filename:'main.ts', 
     compile:['tsc','--target','ES2022','--module','commonjs','--skipLibCheck','--outDir','/tmp/build','/workspace/main.ts'], 
     run:['node','/tmp/build/main.js'], 
     monaco:'typescript', 
     extension:'ts' 
    },
  php: { 
    id:'php', 
    name:'PHP', 
    version:'8.2 (local) / 8.4 (Docker)', 
    image:'devverse/php:8.4', 
    filename:'main.php', 
    run:['php','/workspace/main.php'], 
    monaco:'php',
     extension:'php' 
    },
  ruby: { id:'ruby', 
    name:'Ruby', 
    version:'3.1 (local) / 3.4 (Docker)', 
    image:'devverse/ruby:3.4', 
    filename:'main.rb', 
    run:['ruby','/workspace/main.rb'], 
    monaco:'ruby', 
    extension:'rb' 
  },
  bash: { 
    id:'bash', 
    name:'Bash', 
    version:'5.2', 
    image:'devverse/bash:5.2', 
    filename:'main.sh', 
    run:['bash','/workspace/main.sh'],
     monaco:'shell', 
     extension:'sh' 
    },
};
